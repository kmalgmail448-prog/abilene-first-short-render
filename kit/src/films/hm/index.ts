// "H.M." (Henry Molaison): a 49.6 s Egyptian-Arabic Short in the channel's house style. The words are timed from the
// narrator's own recording (words.json); the voice file goes in public/hm/voice.wav.
import { FilmDef, Word } from '../../types';
import { DURATION, Film } from './film';
import words from './words.json';

export const hm: FilmDef = {
  id: 'HM',
  duration: DURATION,
  words: words as Word[],
  voice: 'hm/voice.wav',
  // house style: one word at a time, white with a thin black outline, no box, 70% down, Cairo Black for Arabic
  captions: { words: 1, y: 0.704, lead: 0.08, font: 'Cairo', weight: 900, size: 104, stroke: 8 },
  create: (canvas, o) => Film.create(canvas, o, 'day'),
};
