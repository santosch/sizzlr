export const esc = (value: unknown) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text without ==mark== delimiters, for speech and word counts. */
export const plain = (text: string) => text.replace(/==/g, "");

/** The sum of a list of numbers. */
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

export type MarkedWord = { w: string; marked: boolean };

/**
 * Words of a text, each knowing whether it sits inside a ==mark==, which may span several words.
 * Markers may sit inside a word's punctuation: `==fast==.`, `"==this==",`.
 */
export const markedWords = (text: string): MarkedWord[] => {
  let inside = false;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      // Every `==` flips the state; the word is marked when any of its letters sit inside.
      const parts = raw.split("==");
      const marked = parts.some((part, i) => (i % 2 === 0 ? inside : !inside) && /[\p{L}\p{N}]/u.test(part));
      if (parts.length % 2 === 0) inside = !inside;
      return { w: parts.join(""), marked };
    });
};

/** How many `==` a text holds; an odd count leaves a marker open and shows on screen. */
export const markerCount = (text: string) => text.split("==").length - 1;

/** Lower-case letters and digits only, to match written words against spoken ones. */
export const normalizeWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
