import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTO_CASHOUT_MS,
  COMP_MS,
  MAX_BUST_MS,
  MIN_BUST_MS,
  bustFromUnit,
  compositeScore,
  displayScore,
  effectiveElapsed,
  isWin,
  nextStreak,
  multiplierAt,
  profileFromUnit,
  scoreFor,
} from './game.ts';

test('multiplier starts at 1x and grows 0.25x per second', () => {
  assert.equal(multiplierAt(0), 1);
  assert.equal(multiplierAt(4000), 2);
  assert.equal(scoreFor(4000), 200);
});

test('bust time is clamped', () => {
  assert.equal(bustFromUnit(0, 10000), MIN_BUST_MS);
  assert.equal(bustFromUnit(0.999999, 14000), MAX_BUST_MS);
});

test('bust time grows with u and with the day mean', () => {
  assert.ok(bustFromUnit(0.5, 14000) > bustFromUnit(0.5, 6500));
  assert.ok(bustFromUnit(0.8, 10000) > bustFromUnit(0.4, 10000));
});

test('profiles cover the unit interval', () => {
  assert.equal(profileFromUnit(0.1), 'Calm');
  assert.equal(profileFromUnit(0.5), 'Windy');
  assert.equal(profileFromUnit(0.9), 'Stormy');
});

test('effective elapsed: honest lag is credited', () => {
  assert.equal(effectiveElapsed(5300, 5000), 5000);
  assert.equal(effectiveElapsed(6280, 5000), 5000);
  assert.equal(effectiveElapsed(6141, 5000), 5000);
});

test('effective elapsed: cheating is capped at COMP_MS', () => {
  assert.equal(effectiveElapsed(9000, 5000), 9000 - COMP_MS);
  assert.equal(effectiveElapsed(9000, 0), 9000 - COMP_MS);
});

test('effective elapsed: bad or impossible claims fall back to server time', () => {
  assert.equal(effectiveElapsed(9000, null), 9000);
  assert.equal(effectiveElapsed(9000, -5), 9000);
  assert.equal(effectiveElapsed(9000, Number.NaN), 9000);
  assert.equal(effectiveElapsed(9000, 12000), 9000);
});

test('auto cash-out is after the longest possible bust', () => {
  assert.ok(AUTO_CASHOUT_MS > MAX_BUST_MS);
});

test('composite score: higher score wins, earlier finish wins ties', () => {
  const early = compositeScore(500, 1000);
  const late = compositeScore(500, 50000000);
  assert.ok(early > late);
  assert.ok(compositeScore(501, 50000000) > early);
  assert.equal(displayScore(early), 500);
  assert.equal(displayScore(compositeScore(0, 3000)), 0);
});

test('win streak needs a cash-out of 2x or more', () => {
  assert.equal(isWin(true, 0), false);
  assert.equal(isWin(false, 1.6), false);
  assert.equal(isWin(false, 2), true);
  assert.equal(isWin(false, 6.25), true);
  assert.equal(multiplierAt(4000), 2);
});

test('shortest possible bust is risky, not free', () => {
  assert.equal(bustFromUnit(0, 10000), MIN_BUST_MS);
  assert.ok(MIN_BUST_MS <= 1000);
});

test('drought counts consecutive days without a 2.0x win, exactly', () => {
  const day = (n: number) => `2026-12-0${n}`;
  let st = { played: 0, wins: 0, drought: 0, lastDate: '' };
  // Day 1 bust, day 2 cash at 1.5x (no win), day 3 bust: three dry days.
  st = nextStreak(st, day(1), false, false);
  assert.equal(st.drought, 1);
  st = nextStreak(st, day(2), true, false);
  assert.equal(st.drought, 2);
  st = nextStreak(st, day(3), true, false);
  assert.equal(st.drought, 3);
  assert.equal(st.played, 3);
  // Same day replay must not count twice.
  assert.equal(nextStreak(st, day(3), false, false).drought, 3);
  // A win resets it; the next miss starts again at 1.
  st = nextStreak(st, day(4), true, true);
  assert.equal(st.drought, 0);
  assert.equal(st.wins, 1);
  st = nextStreak(st, day(5), true, false);
  assert.equal(st.drought, 1);
  // Skipping a day breaks the run: it restarts at 1, not 2.
  st = nextStreak(st, day(7), false, false);
  assert.equal(st.drought, 1);
  assert.equal(st.played, 1);
});
