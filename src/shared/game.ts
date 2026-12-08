// Pure game rules, shared by client and server. No secrets in here.

export type ProfileName = 'Calm' | 'Windy' | 'Stormy';

export const PROFILE_MEAN_MS: Record<ProfileName, number> = {
  Calm: 14000,
  Windy: 10000,
  Stormy: 6500,
};

export const MIN_BUST_MS = 1000;
export const MAX_BUST_MS = 30000;
// Server accepts at most this much extra time over what the client reports.
export const COMP_MS = 1500;
// A day only counts toward the win streak and flair at this multiplier or more.
export const WIN_MIN_MULTIPLIER = 2;
export const AUTO_CASHOUT_MS = MAX_BUST_MS + 2000;

export const multiplierAt = (ms: number): number => 1 + (0.25 * ms) / 1000;

export const scoreFor = (ms: number): number =>
  Math.floor(100 * multiplierAt(ms));

export const profileFromUnit = (u: number): ProfileName =>
  u < 0.34 ? 'Calm' : u < 0.67 ? 'Windy' : 'Stormy';

// Exponential draw with the day's mean, clamped.
export const bustFromUnit = (u: number, meanMs: number): number => {
  const raw = -Math.log(1 - u) * meanMs;
  return Math.round(Math.min(MAX_BUST_MS, Math.max(MIN_BUST_MS, raw)));
};

// Time the server credits for a cash-out. The client's own clock is what the
// player saw, so honest network lag is credited by trusting it. A client may not
// claim more time than really passed, and may not claim less than COMP_MS under
// the real elapsed time, which caps what a cheater can gain.
export const effectiveElapsed = (
  serverElapsedMs: number,
  clientElapsedMs: number | null
): number => {
  if (
    clientElapsedMs === null ||
    !Number.isFinite(clientElapsedMs) ||
    clientElapsedMs < 0
  ) {
    return serverElapsedMs;
  }
  return Math.max(
    serverElapsedMs - COMP_MS,
    Math.min(serverElapsedMs, clientElapsedMs)
  );
};

export type Phase = 'idle' | 'armed' | 'cashed' | 'busted';

export type PlayState = {
  date: string;
  profile: ProfileName;
  phase: Phase;
  startServerMs: number | null;
  serverNowMs: number;
  score: number | null;
  multiplier: number | null;
  beatPercent: number | null;
  rank: number | null;
  top: { name: string; score: number; wins: number }[];
  yesterday: { date: string; top: { name: string; score: number; wins: number }[]; players: number };
  players: number;
  cashed: number;
  busted: number;
  streak: { played: number; wins: number; drought: number };
  flair: string | null;
};

export type ErrorBody = { status: 'error'; message: string };

// Sorted-set score: score first, then earlier finish wins a tie.
export const SCORE_UNIT = 100000;
export const compositeScore = (score: number, finishedMs: number): number => {
  const secondOfDay = Math.floor((finishedMs % 86400000) / 1000);
  return score * SCORE_UNIT + (86399 - secondOfDay);
};
export const displayScore = (composite: number): number =>
  Math.floor(composite / SCORE_UNIT);

export const isWin = (busted: boolean, multiplier: number): boolean =>
  !busted && multiplier >= WIN_MIN_MULTIPLIER;

export type StreakRecord = { played: number; wins: number; drought: number; lastDate: string };

// Streak after finishing a run. `same` = already recorded for this date,
// `consecutive` = last recorded date was exactly the day before.
export const nextStreak = (
  prev: StreakRecord,
  date: string,
  consecutive: boolean,
  win: boolean
): StreakRecord => {
  const same = prev.lastDate === date;
  return {
    played: same ? prev.played : consecutive ? prev.played + 1 : 1,
    wins: !win ? 0 : same ? prev.wins : consecutive ? prev.wins + 1 : 1,
    drought: win ? 0 : same ? prev.drought : consecutive ? prev.drought + 1 : 1,
    lastDate: date,
  };
};
