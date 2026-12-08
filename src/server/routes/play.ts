import { Hono } from 'hono';
import { createHmac, randomUUID } from 'node:crypto';
import { context, realtime, reddit, redis } from '@devvit/web/server';
import {
  COMP_MS,
  MAX_BUST_MS,
  PROFILE_MEAN_MS,
  bustFromUnit,
  compositeScore,
  displayScore,
  isWin,
  nextStreak,
  effectiveElapsed,
  profileFromUnit,
  scoreFor,
  SCORE_UNIT,
} from '../../shared/game';
import type { ErrorBody, Phase, PlayState, ProfileName } from '../../shared/game';

// Replaced at build time: true only for `vite build --mode development` (playtest).
declare const __DEV_TOOLS__: boolean | undefined;
const DEV_MODE: boolean = typeof __DEV_TOOLS__ !== 'undefined' && __DEV_TOOLS__ === true;
const TICKER_CHANNEL = 'game_ticker';

type Run = {
  token: string;
  startServerMs: number;
  bustMs: number;
  phase: Phase;
  score: number | null;
  multiplier: number | null;
};

type Streak = { played: number; wins: number; drought: number; lastDate: string };

export const play = new Hono();

const utcDate = (): string => new Date().toISOString().slice(0, 10);

const dayBefore = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const parseRun = (raw: string | undefined): Run | null => {
  if (!raw) return null;
  const v: unknown = JSON.parse(raw);
  if (
    isRecord(v) &&
    typeof v.token === 'string' &&
    typeof v.startServerMs === 'number' &&
    typeof v.bustMs === 'number' &&
    (v.phase === 'armed' || v.phase === 'cashed' || v.phase === 'busted')
  ) {
    return {
      token: v.token,
      startServerMs: v.startServerMs,
      bustMs: v.bustMs,
      phase: v.phase,
      score: typeof v.score === 'number' ? v.score : null,
      multiplier: typeof v.multiplier === 'number' ? v.multiplier : null,
    };
  }
  return null;
};

const parseStreak = (raw: string | undefined): Streak => {
  if (!raw) return { played: 0, wins: 0, drought: 0, lastDate: '' };
  const v: unknown = JSON.parse(raw);
  if (
    isRecord(v) &&
    typeof v.played === 'number' &&
    typeof v.wins === 'number' &&
    typeof v.lastDate === 'string'
  ) {
    return {
      played: v.played,
      wins: v.wins,
      drought: typeof v.drought === 'number' ? v.drought : 0,
      lastDate: v.lastDate,
    };
  }
  return { played: 0, wins: 0, drought: 0, lastDate: '' };
};

// Secret lives only in Redis. Never in code, never in a response.
const getSecret = async (): Promise<string> => {
  await redis.set('game:secret', randomUUID(), { nx: true });
  const secret = await redis.get('game:secret');
  if (!secret) throw new Error('no secret');
  return secret;
};

const unitFrom = (secret: string, input: string): number => {
  const h = createHmac('sha256', secret).update(input).digest();
  return h.readUInt32BE(0) / 0x100000000;
};

const profileFor = async (date: string): Promise<ProfileName> => {
  const secret = await getSecret();
  return profileFromUnit(unitFrom(secret, `profile:${date}`));
};

const dayFor = (dateQuery: string | undefined): string =>
  DEV_MODE && dateQuery ? dateQuery : utcDate();

const runKey = (date: string, uid: string) => `play:run:${date}:${uid}`;
const finKey = (date: string, uid: string) => `play:fin:${date}:${uid}`;
const boardKey = (date: string) => `play:board:${date}`;
const streakKey = (uid: string) => `play:streak:${uid}`;
const NAMES_KEY = 'play:names';
const winsKey = (date: string) => `play:wins:${date}`;
const prevStreakKey = (date: string, uid: string) => `play:prevstreak:${date}:${uid}`;

const publish = async (event: Record<string, string | number | boolean>) => {
  try {
    await realtime.send(TICKER_CHANNEL, { ...event, ts: Date.now() });
  } catch (e) {
    console.log(`PLAY_RT_ERR ${String(e)}`);
  }
};

// Top rows of a day's board with names. Rows without a stored name are hidden.
const topFor = async (
  date: string,
  n: number
): Promise<{ name: string; score: number; wins: number }[]> => {
  const rows = await redis.zRange(boardKey(date), 0, n - 1, { by: 'rank', reverse: true });
  const all = await Promise.all(
    rows.map(async (row) => ({
      name: await redis.hGet(NAMES_KEY, row.member),
      score: displayScore(row.score),
      wins: Number((await redis.hGet(winsKey(date), row.member)) ?? '0'),
    }))
  );
  return all.flatMap((t) => (t.name ? [{ name: t.name, score: t.score, wins: t.wins }] : []));
};

const buildState = async (
  date: string,
  uid: string,
  run: Run | null,
  flair: string | null
): Promise<PlayState> => {
  const [profile, players, streakRaw, bustedMembers, top, yTop, yPlayers] = await Promise.all([
    profileFor(date),
    redis.zCard(boardKey(date)),
    redis.get(streakKey(uid)),
    redis.zRange(boardKey(date), 0, SCORE_UNIT - 1, { by: 'score' }),
    topFor(date, 5),
    topFor(dayBefore(date), 3),
    redis.zCard(boardKey(dayBefore(date))),
  ]);
  let beatPercent: number | null = null;
  let rank: number | null = null;
  if (run && run.phase !== 'armed') {
    const asc = await redis.zRank(boardKey(date), uid);
    if (asc !== undefined) rank = players - asc;
    if (players > 1) {
      const myScore = run.score ?? 0;
      const lower =
        myScore > 0
          ? (await redis.zRange(boardKey(date), 0, myScore * SCORE_UNIT - 1, { by: 'score' })).length
          : 0;
      beatPercent = Math.round((100 * lower) / (players - 1));
    }
  }
  const streakNow = parseStreak(streakRaw);
  const alive = streakNow.lastDate === date || streakNow.lastDate === dayBefore(date);
  return {
    date,
    profile,
    phase: run ? run.phase : 'idle',
    startServerMs: run ? run.startServerMs : null,
    serverNowMs: Date.now(),
    score: run ? run.score : null,
    multiplier: run ? run.multiplier : null,
    beatPercent,
    rank,
    top,
    yesterday: { date: dayBefore(date), top: yTop, players: yPlayers },
    players,
    cashed: players - bustedMembers.length,
    busted: bustedMembers.length,
    streak: alive
      ? { played: streakNow.played, wins: streakNow.wins, drought: streakNow.drought }
      : { played: 0, wins: 0, drought: 0 },
    flair,
  };
};

// Turn an armed run that nobody cashed out in time into a bust.
const settleIfExpired = async (
  date: string,
  uid: string,
  run: Run
): Promise<Run> => {
  if (run.phase !== 'armed') return run;
  if (Date.now() - run.startServerMs < MAX_BUST_MS + COMP_MS + 1000) return run;
  return finalize(date, uid, run, run.bustMs, (await reddit.getCurrentUsername()) ?? null);
};

const finalize = async (
  date: string,
  uid: string,
  run: Run,
  elapsedMs: number,
  username: string | null
): Promise<Run> => {
  const busted = elapsedMs >= run.bustMs;
  const done: Run = {
    ...run,
    phase: busted ? 'busted' : 'cashed',
    score: busted ? 0 : scoreFor(elapsedMs),
    multiplier: busted ? 0 : scoreFor(elapsedMs) / 100,
  };

  // Only one request may finalize a run.
  const finToken = randomUUID();
  await redis.set(finKey(date, uid), finToken, { nx: true });
  const won = (await redis.get(finKey(date, uid))) === finToken;
  if (!won) {
    await new Promise((r) => setTimeout(r, 300));
    return parseRun(await redis.get(runKey(date, uid))) ?? done;
  }

  await redis.set(runKey(date, uid), JSON.stringify(done));
  await redis.zAdd(boardKey(date), {
    member: uid,
    score: compositeScore(done.score ?? 0, Date.now()),
  });
  if (username) await redis.hSet(NAMES_KEY, { [uid]: username });

  const prev = parseStreak(await redis.get(streakKey(uid)));
  await redis.set(prevStreakKey(date, uid), JSON.stringify(prev));
  const consecutive = prev.lastDate === dayBefore(date);
  const win = isWin(busted, done.multiplier ?? 0);
  const next: Streak = nextStreak(prev, date, consecutive, win);
  await redis.set(streakKey(uid), JSON.stringify(next));
  await redis.hSet(winsKey(date), { [uid]: String(next.wins) });

  await publish({
    type: 'result',
    busted,
    multiplier: done.multiplier ?? 0,
  });

  if (win && username && context.subredditName) {
    try {
      await reddit.setUserFlair({
        subredditName: context.subredditName,
        username,
        text: `Survivor ${next.wins}`,
        backgroundColor: '#FFB000',
        textColor: 'dark',
      });
    } catch (e) {
      console.log(`PLAY_FLAIR_ERR ${String(e)}`);
    }
  }
  return done;
};

play.get('/state', async (c) => {
  const uid = context.userId;
  if (!uid) return c.json<ErrorBody>({ status: 'error', message: 'no user' }, 401);
  const date = dayFor(c.req.query('date'));
  let run = parseRun(await redis.get(runKey(date, uid)));
  if (run) run = await settleIfExpired(date, uid, run);
  return c.json<PlayState>(await buildState(date, uid, run, null));
});

play.post('/arm', async (c) => {
  const uid = context.userId;
  if (!uid) return c.json<ErrorBody>({ status: 'error', message: 'no user' }, 401);
  const date = dayFor(c.req.query('date'));

  const secret = await getSecret();
  const profile = await profileFor(date);
  const devBust = DEV_MODE ? Number(c.req.query('devBust') ?? '0') : 0;
  const bustMs =
    devBust > 0
      ? devBust
      : bustFromUnit(
          unitFrom(secret, `bust:${date}:${uid}`),
          PROFILE_MEAN_MS[profile]
        );
  const token = randomUUID();
  const fresh: Run = {
    token,
    startServerMs: Date.now(),
    bustMs,
    phase: 'armed',
    score: null,
    multiplier: null,
  };
  await redis.set(runKey(date, uid), JSON.stringify(fresh), { nx: true });
  const stored = parseRun(await redis.get(runKey(date, uid)));
  const mine = stored !== null && stored.token === token;
  const run = stored ? await settleIfExpired(date, uid, stored) : null;
  console.log(`PLAY_ARM ${JSON.stringify({ uid, date, mine })}`);
  // bustMs and token are never part of a response.
  return c.json<PlayState>(await buildState(date, uid, run, null), mine ? 200 : 409);
});

play.post('/cashout', async (c) => {
  const uid = context.userId;
  if (!uid) return c.json<ErrorBody>({ status: 'error', message: 'no user' }, 401);
  const date = dayFor(c.req.query('date'));

  const body: unknown = await c.req.json().catch(() => null);
  const clientElapsed =
    isRecord(body) && typeof body.clientElapsedMs === 'number'
      ? body.clientElapsedMs
      : null;

  const run = parseRun(await redis.get(runKey(date, uid)));
  if (!run) return c.json<ErrorBody>({ status: 'error', message: 'not armed' }, 404);
  if (run.phase !== 'armed') {
    return c.json<PlayState>(await buildState(date, uid, run, null), 409);
  }

  const serverElapsed = Date.now() - run.startServerMs;
  const effective = effectiveElapsed(serverElapsed, clientElapsed);
  const username = (await reddit.getCurrentUsername()) ?? null;
  const done = await finalize(date, uid, run, effective, username);

  // Server log only (never sent to the client).
  console.log(
    `PLAY_CASHOUT ${JSON.stringify({
      uid,
      serverElapsed,
      clientElapsed,
      effective,
      bustMs: run.bustMs,
      phase: done.phase,
      lagMs: clientElapsed === null ? null : serverElapsed - clientElapsed,
    })}`
  );
  const flair = done.phase === 'cashed' ? 'set' : null;
  return c.json<PlayState>(await buildState(date, uid, done, flair));
});

// Testing only.
play.post('/dev/reset', async (c) => {
  if (!DEV_MODE) return c.json<ErrorBody>({ status: 'error', message: 'off' }, 404);
  const uid = context.userId;
  if (!uid) return c.json<ErrorBody>({ status: 'error', message: 'no user' }, 401);
  const date = dayFor(c.req.query('date'));
  console.log(`PLAY_RESET ${JSON.stringify({ uid, date })}`);
  const prevRaw = await redis.get(prevStreakKey(date, uid));
  if (prevRaw) {
    await redis.set(streakKey(uid), prevRaw);
    await redis.del(prevStreakKey(date, uid));
  }
  await redis.hDel(winsKey(date), [uid]);
  await redis.del(runKey(date, uid), finKey(date, uid));
  await redis.zRem(boardKey(date), [uid]);
  return c.json({ status: 'reset', date });
});
