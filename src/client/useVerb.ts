import { useEffect, useRef, useState } from 'react';
import { verbDecks } from './voice';

// Endless rotating word. The mood (0 calm, 1 nervous, 2 devilish) comes from the caller
// at each swap, and a deck never repeats until it has been used up.
export const useVerb = (active: boolean, everyMs: number, mood: () => number): string => {
  const [word, setWord] = useState('Soliloquizing...');
  const moodRef = useRef(mood);
  useEffect(() => {
    moodRef.current = mood;
  });
  useEffect(() => {
    if (!active) return;
    const decks = verbDecks();
    const counts = [0, 0, 0];
    const id = setInterval(() => {
      const m = Math.min(2, Math.max(0, moodRef.current()));
      const deck = decks[m] as string[];
      const n = counts[m] as number;
      counts[m] = n + 1;
      setWord(`${deck[n % deck.length]}...`);
    }, everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
  return word;
};
