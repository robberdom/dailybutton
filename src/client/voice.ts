// The game's voice: roasts for results and an endless pool of silly verbs.
import type { PlayState } from '../shared/game';

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

// Same inputs always give the same line, so re-renders never flicker the copy.
const pick = <T,>(pool: readonly T[], seed: string): T =>
  pool[hash(seed) % pool.length] as T;

const BUST_FIRST = [
  'Boom. Better luck tomorrow, sistah.',
  'It blew. It does that.',
  'Kaboom. Tragic. Anyway.',
  'Greed met gravity.',
  'The button had other plans.',
  'Gone. Reduced to atoms.',
  'Better luck tomorrow, sisturd.',
];
const BUST_SECOND = [
  'Ahh shit, here we go again.',
  'Two days without a win. Bold strategy.',
  'The fuse knows you now.',
  'Another miss. Impressive in its own way.',
];
const BUST_LONG = [
  'Day {n} without a win. The button is not mad, just disappointed.',
  '{n} days dry. It is not you, it is me.',
  'Another one. {n} days without a win. Have you tried tapping sooner?',
  '{n} days of nothing. We admire the commitment.',
];
const BUST_ABYSS = [
  '{n} days. Are you holding it wrong?',
  '{n} days without a win. Legend of the dry spell.',
  'Day {n}. Maybe the button is the one that is lucky.',
];
const LOW = [
  'Safe. Boring. Alive.',
  'Cashed in early. Your mother is proud.',
  'A small win is still a win. Technically.',
  'Cautious. We saw that.',
];
const OKAY = [
  'Not bad, sistah.',
  'Respectable. Dangerous, even.',
  'Solid nerves. Decent haircut.',
  'Look at you, surviving.',
];
const GREAT = [
  'Nerves of steel. Pulse of a lizard.',
  'That was suspicious. Good suspicious.',
  'Hold your applause. Actually, do not.',
];
const WILD = [
  'Unhinged. We love it.',
  'You looked fear in the eye and tapped late.',
  'Okay, who gave you the cheat code?',
];
const COMEBACK = [
  'Finally. The drought is over.',
  'Look who remembered how to click.',
  'The comeback arc has begun.',
];
const HOT_STREAK = [
  '{n} wins in a row. Touch grass? Actually, keep going.',
  'Survivor {n}. The button fears you.',
  '{n} days running. Suspiciously good.',
];

const fill = (line: string, n: number): string => line.replace('{n}', String(n));

export const roastFor = (s: PlayState, who: string): string => {
  const seed = `${s.date}:${who}:${s.score ?? 0}`;
  const { drought, wins } = s.streak;
  if (s.phase === 'busted') {
    if (drought >= 5) return fill(pick(BUST_ABYSS, seed), drought);
    if (drought >= 3) return fill(pick(BUST_LONG, seed), drought);
    if (drought === 2) return pick(BUST_SECOND, seed);
    return pick(BUST_FIRST, seed);
  }
  const m = s.multiplier ?? 0;
  if (wins >= 3) return fill(pick(HOT_STREAK, seed), wins);
  if (m >= 7) return pick(WILD, seed);
  if (m >= 4) return pick(GREAT, seed);
  if (m >= 2) return pick(OKAY, seed);
  return pick(LOW, seed);
};

// Roast shown once you come back after a rough patch, before you even play.
export const welcomeFor = (s: PlayState): string | null => {
  const d = s.streak.drought;
  if (d >= 3) return `${d} days without a win. Today is the day. Probably not.`;
  if (d === 2) return 'Two misses. The third one is the charm. Allegedly.';
  return null;
};

export const comebackLine = (seed: string): string => pick(COMEBACK, seed);

// Three moods: harmless while the number is low, devilish near the end.
const VERBS: readonly (readonly string[])[] = [
  [
    'Soliloquizing', 'Marinating', 'Overthinking', 'Connotating', 'Cogitating', 'Calibrating nerves',
    'Stretching thumbs', 'Polishing the detonator', 'Counting fuses', 'Checking vibes', 'Sniffing the wind',
    'Rehearsing excuses', 'Doomscrolling', 'Whittling patience', 'Wondering about Gary', 'Doing mental math',
    'Pretending to be calm', 'Rubbing the lucky pixel', 'Consulting the oracle', 'Brewing courage',
    'Pacing the room', 'Reading tea leaves', 'Counting to potato', 'Shuffling destiny',
  ],
  [
    'Sweating', 'Fretting', 'Hyperventilating', 'Bargaining', 'Negotiating with gravity', 'Praying to RNG',
    'Spiraling', 'Clenching', 'Chewing nails', 'Rationalizing', 'Hedging', 'Eyeing the exit', 'Muttering',
    'Ignoring advice', 'Trusting the gut', 'Flirting with disaster', 'Bluffing the algorithm',
    'Contemplating tap-out', 'Tuning the dread', 'Lighting a candle', 'Buffering bravery', 'Priming the spark',
  ],
  [
    'Selling your soul', 'Signing the contract', 'Cackling', 'Whispering to the abyss', 'Feeding the fuse',
    'Hearing voices', 'Tempting fate', 'Summoning something', 'Making a deal with the button',
    'Sacrificing a thumb', 'Gaslighting the fuse', 'Staring into the void', 'Too deep to stop',
    'Ignoring the screaming', 'Compiling regret', 'Dancing with the devil', 'Greed intensifies',
    'Feeling the heat', 'Hell-bent', 'Questioning everything', 'Pushing your luck off a cliff',
  ],
];

const shuffle = (src: readonly string[]): string[] => {
  const a = [...src];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j] as string, a[i] as string];
  }
  return a;
};

export const verbDecks = (): string[][] => VERBS.map(shuffle);
