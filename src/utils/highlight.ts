import { STOP_WORDS } from '../constants';
import { stemWord } from './text';

/** Words like "a", "of" and "their" hold a sentence together but carry no idea worth emphasizing. */
export const isFillerWord = (word: string): boolean => !/[\p{L}\p{N}]/u.test(word) || STOP_WORDS.has(word);

/**
 * Whether a word is one of the words in a term, allowing for plurals and endings.
 * Compares whole words: looking for letters inside the term makes "a" match "matrix"
 * and "one" match "component".
 */
export const isWordInTerm = (word: string, term: string): boolean => {
  const stem = stemWord(word);
  return term.split(/[\s-]+/).some(part => part === word || stemWord(part) === stem);
};
