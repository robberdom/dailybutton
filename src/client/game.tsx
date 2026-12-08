import './index.css';

import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { connectRealtime, context, showToast } from '@devvit/web/client';
import { AUTO_CASHOUT_MS, WIN_MIN_MULTIPLIER, multiplierAt } from '../shared/game';
import type { ErrorBody, PlayState } from '../shared/game';
import { roastFor, welcomeFor } from './voice';
import { useVerb } from './useVerb';
import { makeShareCard } from './shareCard';

// Replaced at build time: true only for `vite build --mode development` (playtest).
declare const __DEV_TOOLS__: boolean | undefined;
const DEV_MODE: boolean = typeof __DEV_TOOLS__ !== 'undefined' && __DEV_TOOLS__ === true;

type TickerMsg = { type: string; busted?: boolean; multiplier?: number; ts: number };

export const App = () => {
  const [state, setState] = useState<PlayState | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [cardUrl, setCardUrl] = useState<string | null>(null);
  const [shareWhy, setShareWhy] = useState('');
  const cardRef = useRef<Blob | null>(null);
  const [nextIn, setNextIn] = useState('');
  const numRef = useRef<HTMLParagraphElement | null>(null);
  const appRef = useRef<HTMLDivElement | null>(null);
  const [dateOverride, setDateOverride] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [lagNote, setLagNote] = useState('');
  const [edgeLog, setEdgeLog] = useState<string[]>([]);
  const [edgeBusy, setEdgeBusy] = useState(false);
  const baseRef = useRef<{ offsetMs: number; t0: number } | null>(null);
  const cashingRef = useRef(false);
  const phaseRef = useRef('idle');

  const q = dateOverride ? `?date=${encodeURIComponent(dateOverride)}` : '';

  const adopt = useCallback((s: PlayState) => {
    setState(s);
    setPending(false);
    if (s.phase === 'armed' && s.startServerMs !== null) {
      baseRef.current = {
        offsetMs: s.serverNowMs - s.startServerMs,
        t0: performance.now(),
      };
    } else {
      baseRef.current = null;
    }
  }, []);

  const [reloadN, setReloadN] = useState(0);

  useEffect(() => {
    let live = true;
    void fetch(`/api/play/state${q}`)
      .then((res) => res.json())
      .then((body: PlayState | ErrorBody) => {
        if (!live) return;
        if ('status' in body) setError(body.message);
        else {
          setError('');
          adopt(body);
        }
      });
    return () => {
      live = false;
    };
  }, [q, adopt, reloadN]);

  useEffect(() => {
    const conn = connectRealtime<TickerMsg>({
      channel: 'game_ticker',
      onMessage: (m) => {
        if (m.type !== 'result') return;
        const line = m.busted
          ? 'Someone busted'
          : `Someone cashed out at ${m.multiplier?.toFixed(2)}x`;
        setEvents((e) => [line, ...e].slice(0, 8));
        // Someone finished: refresh the board unless we are mid-run.
        if (phaseRef.current !== 'armed') setReloadN((n) => n + 1);
      },
    });
    return () => {
      void conn.disconnect();
    };
  }, []);

  const clientElapsed = (): number => {
    const b = baseRef.current;
    return b ? b.offsetMs + (performance.now() - b.t0) : 0;
  };

  const phase = state?.phase;

  useEffect(() => {
    phaseRef.current = phase ?? 'idle';
  }, [phase]);
  const arm = async (devBust = 0) => {
    const sep = q ? '&' : '?';
    const extra = devBust > 0 ? `${sep}devBust=${devBust}` : '';
    setPending(true);
    try {
      const res = await fetch(`/api/play/arm${q}${extra}`, { method: 'POST' });
      const body: PlayState | ErrorBody = await res.json();
      if ('status' in body) {
        setError(body.message);
        setPending(false);
      } else {
        setError('');
        cashingRef.current = false;
        adopt(body);
      }
    } catch {
      setError('Could not reach the server. Try again.');
      setPending(false);
    }
  };

  const cashOut = useCallback(async () => {
    if (cashingRef.current) return;
    cashingRef.current = true;
    setPending(true);
    const sent = Math.round(clientElapsed());
    const t = performance.now();
    try {
      const res = await fetch(`/api/play/cashout${q}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientElapsedMs: sent }),
      });
      const body: PlayState | ErrorBody = await res.json();
      setLagNote(`cash-out round trip ${Math.round(performance.now() - t)} ms`);
      if ('status' in body) {
        setError(body.message);
        setPending(false);
      } else {
        setError('');
        adopt(body);
      }
    } catch {
      cashingRef.current = false;
      setError('Cash-out did not reach the server. Tap again.');
      setPending(false);
    }
  }, [q, adopt]);

  useEffect(() => {
    if (phase !== 'armed') return;
    let raf = 0;
    let lastHot = false;
    const tick = () => {
      const e = clientElapsed();
      const m = multiplierAt(e);
      if (numRef.current) numRef.current.textContent = `${m.toFixed(2)}x`;
      const el = appRef.current;
      if (el) {
        const heat = Math.min(1, (m - 1) / 5);
        el.style.setProperty('--heat', heat.toFixed(3));
        const hot = heat > 0.6;
        if (hot !== lastHot) {
          lastHot = hot;
          el.dataset.hot = hot ? '1' : '0';
        }
      }
      if (e > AUTO_CASHOUT_MS) void cashOut();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, cashOut]);

  // Countdown to the next UTC day.
  useEffect(() => {
    if (phase !== 'cashed' && phase !== 'busted') return;
    const calc = () => {
      const now = Date.now();
      const ms = 86400000 - (now % 86400000);
      const h = Math.floor(ms / 3600000);
      const m = Math.floor((ms % 3600000) / 60000);
      setNextIn(h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m`);
    };
    calc();
    const id = setInterval(calc, 30000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    cardRef.current = null;
    if (!state || (state.phase !== 'cashed' && state.phase !== 'busted')) return;
    let live = true;
    const m = state.multiplier ?? 0;
    const beat =
      state.phase === 'cashed' && state.beatPercent !== null && state.players > 1
        ? state.beatPercent
        : null;
    void makeShareCard({
      kind: state.phase,
      multiplier: m,
      score: state.score ?? 0,
      roast: roastFor(state, context.username ?? 'anon'),
      date: state.date,
      name: context.username ?? 'anon',
      beat,
    })
      .then((b) => {
        if (live) cardRef.current = b;
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [state]);

  const verb = useVerb(phase !== undefined, phase === 'armed' ? 1300 : 2400, () => {
    if (phaseRef.current !== 'armed') return 0;
    const m = multiplierAt(clientElapsed());
    return m < 2 ? 0 : m < 4 ? 1 : 2;
  });

  // DEV: automated edge test. Presses at exact client times around the 6.0 s bust.
  const edgeTest = async () => {
    if (edgeBusy) return;
    setEdgeBusy(true);
    setEdgeLog([]);
    const targets = [5000, 5300, 5600, 5700, 5800, 5850, 5900, 5950, 6000, 6050, 6100, 6150, 6200, 6400, 6700, 7000];
    const sep = q ? '&' : '?';
    for (const target of targets) {
      await fetch(`/api/play/dev/reset${q}`, { method: 'POST' });
      const armRes = await fetch(`/api/play/arm${q}${sep}devBust=6000`, { method: 'POST' });
      const armBody: PlayState | ErrorBody = await armRes.json();
      if ('status' in armBody || armBody.startServerMs === null) {
        setEdgeLog((l) => [...l, `target ${target}: arm failed`]);
        continue;
      }
      const offset = armBody.serverNowMs - armBody.startServerMs;
      const t0 = performance.now();
      const now = () => offset + (performance.now() - t0);
      while (now() < target) {
        await new Promise((r) => setTimeout(r, 4));
      }
      const sent = Math.round(now());
      const res = await fetch(`/api/play/cashout${q}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientElapsedMs: sent }),
      });
      const out: PlayState | ErrorBody = await res.json();
      const phaseOut = 'status' in out ? 'error' : out.phase;
      const expected = sent >= 6000 ? 'busted' : 'cashed';
      setEdgeLog((l) => [
        ...l,
        `target ${target} sent ${sent} -> ${phaseOut} (expected ${expected}) ${phaseOut === expected ? 'OK' : 'MISMATCH'}`,
      ]);
    }
    setEdgeBusy(false);
    setReloadN((n) => n + 1);
  };

  const reset = async () => {
    await fetch(`/api/play/dev/reset${q}`, { method: 'POST' });
    cashingRef.current = false;
    setReloadN((n) => n + 1);
  };

  if (!state) return <div className="loading">{error || 'Loading...'}</div>;

  const done = state.phase === 'cashed' || state.phase === 'busted';
  const mult = state.multiplier ?? 0;
  const winDay = state.phase === 'cashed' && mult >= WIN_MIN_MULTIPLIER;
  const me = context.username;
  const moodLine: Record<string, string> = {
    Calm: 'Long fuses today.',
    Windy: 'Medium fuses today.',
    Stormy: 'Short fuses today.',
  };
  const rows = state.top.filter((t) => t.name);

  const showBeatNow = state.phase === 'cashed' && state.beatPercent !== null && state.players > 1;
  const roast = done ? roastFor(state, me ?? 'anon') : '';
  const toDataUrl = (b: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('read'));
      r.readAsDataURL(b);
    });

  const share = async () => {
    let why: string;
    try {
      let blob = cardRef.current;
      if (!blob) {
        blob = await makeShareCard({
          kind: state.phase === 'cashed' ? 'cashed' : 'busted',
          multiplier: mult,
          score: state.score ?? 0,
          roast,
          date: state.date,
          name: me ?? 'anon',
          beat: showBeatNow ? state.beatPercent : null,
        });
        cardRef.current = blob;
      }
      if (typeof navigator.share === 'function') {
        try {
          const file = new File([blob], 'daily-button.png', { type: 'image/png' });
          await navigator.share({ files: [file], text: 'r/dailybutton' });
          return;
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return;
          why = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        }
      } else {
        why = 'navigator.share missing';
      }
      setShareWhy(why);
      setCardUrl(await toDataUrl(blob));
    } catch {
      showToast('Could not make the card. Screenshot it instead.');
    }
  };
  const showBeat = state.phase === 'cashed' && state.beatPercent !== null && state.players > 1;

  const resultJsx = done && (
    <section className="result" data-kind={state.phase} aria-live="polite">
      <p className="roast">{roast}</p>
      <h1 className="num">{state.phase === 'cashed' ? `${mult.toFixed(2)}x` : 'Busted'}</h1>
      <p className="score num">{state.phase === 'cashed' ? `Score ${state.score}` : 'Score 0'}</p>
      {showBeat && (
        <div className="stat">
          <b className="num">{state.beatPercent}%</b>
          <span>of today's players beaten</span>
          <i style={{ ['--w' as string]: `${state.beatPercent}%` }} />
        </div>
      )}
      <ul className="facts">
        {state.players <= 1 ? (
          <li>First player today</li>
        ) : (
          state.rank !== null && (
            <li className="num">
              Rank #{state.rank} of {state.players}
            </li>
          )
        )}
        {state.streak.wins > 0 && (
          <li className="num">
            {state.streak.wins} {state.streak.wins === 1 ? 'win' : 'wins'} in a row
          </li>
        )}
        {state.streak.drought >= 2 && (
          <li className="num">{state.streak.drought} days without a win</li>
        )}
      </ul>
      {winDay && state.streak.wins > 0 && (
        <p className="note">Flair earned: Survivor {state.streak.wins}</p>
      )}
      {state.phase === 'cashed' && !winDay && (
        <p className="note">Under {WIN_MIN_MULTIPLIER.toFixed(1)}x: no win streak today.</p>
      )}
      <button className="share" onClick={() => void share()}>
        Share card
      </button>
      <p className="next num">Come back tomorrow{nextIn ? ` (${nextIn})` : ''}.</p>
      <p className="vibe" key={verb}>
        {verb}
      </p>
    </section>
  );

  return (
    <div className="app" ref={appRef} data-phase={state.phase}>
      <div className="field">
        <header className="top">
          <span className="mark">Daily Button</span>
          {state.streak.played > 0 && (
            <span className="streak num">Day {state.streak.played} in a row</span>
          )}
        </header>

        {state.phase === 'idle' && (
          <>
            <div className="tape" aria-hidden="true">
              <span>One try a day / one try a day / one try a day / one try a day / </span>
              <span>One try a day / one try a day / one try a day / one try a day / </span>
            </div>
            <main className="stage">
              <h1 className="mood">
                {state.profile}
                <span>{moodLine[state.profile]}</span>
              </h1>
              <p className="rule">
                Hold for a bigger multiplier. Cash out before it blows.
              </p>
              {welcomeFor(state) && <p className="taunt">{welcomeFor(state)}</p>}
              <div className="dial">
                <button className="arm" disabled={pending} onClick={() => void arm()}>
                  {pending ? '...' : 'Arm'}
                </button>
              </div>
              <p className="vibe" key={verb}>
                {verb}
              </p>
              <p className="winrule">
                Cash out at <b className="num">{WIN_MIN_MULTIPLIER.toFixed(1)}x</b> or more to
                keep your win streak.
              </p>
              <p className="meta num">
                {state.players === 0
                  ? 'Nobody has played yet today. Be first on the board.'
                  : `${state.players} played today, ${state.cashed} cashed out, ${state.busted} busted`}
              </p>
            </main>
          </>
        )}

        {state.phase === 'armed' && (
          <main className="run">
            <p className="big num" ref={numRef} aria-live="off">
              1.00x
            </p>
            <p className="vibe vibe-run" key={verb}>
              {verb}
            </p>
            <button className="cash" disabled={pending} onClick={() => void cashOut()}>
              {pending ? 'Locking in...' : 'Cash out'}
            </button>
          </main>
        )}

        {resultJsx}
      </div>

      {state.phase !== 'armed' && (
        <div className="sheet">
          <h2 className="section-title" style={{ marginTop: '0.75rem' }}>Top today</h2>
          {rows.length === 0 ? (
            <div className="board">
              <p className="empty">No results yet.</p>
            </div>
          ) : (
            <ol className="board">
              {rows.map((t, i) => (
                <li className="row" key={`${i}-${t.name}`} data-me={t.name === me ? '1' : '0'}>
                  <span className="rank num">{i + 1}</span>
                  <span className="who">
                    u/{t.name}
                    {t.wins > 1 && <small className="num">{t.wins} wins in a row</small>}
                  </span>
                  <span className="pts num">{t.score}</span>
                </li>
              ))}
            </ol>
          )}

          {state.yesterday.top.length > 0 && (
            <>
              <h2 className="section-title" data-sub style={{ marginTop: '1.75rem' }}>
                Yesterday ({state.yesterday.date.slice(5)})
              </h2>
              <ol className="board board-y">
                {state.yesterday.top.map((t, i) => (
                  <li className="row" key={`y${i}-${t.name}`} data-me={t.name === me ? '1' : '0'}>
                    <span className="rank num">{i + 1}</span>
                    <span className="who">u/{t.name}</span>
                    <span className="pts num">{t.score}</span>
                  </li>
                ))}
              </ol>
              <p className="ynote num">{state.yesterday.players} played yesterday</p>
            </>
          )}

          {events.length > 0 && (
            <>
              <h2 className="section-title" data-sub style={{ marginTop: '1.75rem' }}>Live</h2>
              <ul className="ticker">
                {events.map((e, i) => (
                  <li key={`${i}-${e}`} data-bust={e.includes('busted') ? '1' : '0'}>
                    {e}
                  </li>
                ))}
              </ul>
            </>
          )}

          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}

          {DEV_MODE && (
            <details className="dev">
              <summary>dev tools</summary>
              {lagNote && <div>{lagNote}</div>}
              <input
                value={dateOverride}
                placeholder="YYYY-MM-DD"
                onChange={(e) => setDateOverride(e.target.value)}
                style={{ width: 120 }}
              />
              <button onClick={() => void reset()}>Reset my run</button>
              <button onClick={() => void arm(6000)}>Arm (bust at 6.0s)</button>
              <button onClick={() => setReloadN((n) => n + 1)}>Reload</button>
              <button onClick={() => void edgeTest()} disabled={edgeBusy}>
                {edgeBusy ? 'Running edge test...' : 'Run edge test (16 runs, keep this tab open)'}
              </button>
              {edgeLog.map((l) => (
                <div key={l}>{l}</div>
              ))}
            </details>
          )}
        </div>
      )}

      {cardUrl && (
        <div className="cardview" role="dialog" aria-label="Share card">
          <img src={cardUrl} alt="Your Daily Button result card" />
          <div className="cardbar">
            <p>Screenshot this card to share it.</p>
            <button className="share" onClick={() => setCardUrl(null)}>
              Close
            </button>
            {DEV_MODE && shareWhy && <p className="whyfail">image share failed: {shareWhy}</p>}
          </div>
        </div>
      )}

      {state.phase === 'armed' && error && (
        <p className="err" role="alert" style={{ padding: '0 1rem', color: 'inherit' }}>
          {error}
        </p>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
