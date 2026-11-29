import { describe, expect, it } from "vitest";
import { markedWords, wordIndex } from "../src/text.ts";

describe("markedWords", () => {
  it("closes a mark before punctuation", () => {
    expect(markedWords("Variables in ==legal texts==. Done")).toEqual([
      { w: "Variables", marked: false },
      { w: "in", marked: false },
      { w: "legal", marked: true },
      { w: "texts.", marked: true },
      { w: "Done", marked: false },
    ]);
  });

  it("opens a mark after punctuation and handles one-word marks", () => {
    expect(markedWords('He said "==this==", ==twice==!').map((m) => m.marked)).toEqual([false, false, true, true]);
    expect(markedWords('He said "==this==", ==twice==!').map((m) => m.w)).toEqual(["He", "said", '"this",', "twice!"]);
  });
});

describe("wordIndex", () => {
  it("finds a word or phrase by its first occurrence, ignoring case, marks and punctuation", () => {
    expect(wordIndex("The ==cold start== is gone, cold.", "cold")).toBe(1);
    expect(wordIndex("The ==cold start== is gone, cold.", "Cold start")).toBe(1);
    expect(wordIndex("The cold start is gone.", "gone")).toBe(4);
    expect(wordIndex("The cold start is gone.", 3)).toBe(3);
    expect(wordIndex("The cold start is gone.", "warm")).toBe(-1);
  });
});
