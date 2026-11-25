import { describe, expect, it } from "vitest";
import { normalizeText, tokenize, voices } from "../src/kokoro.ts";

describe("normalizeText", () => {
  it("spells out years, times, money and decimals", () => {
    expect(normalizeText("back in the 1990s")).toBe("back in the 19 90s");
    expect(normalizeText("at 3:05 or 10:00")).toBe("at 3 oh 5 or 10 o'clock");
    expect(normalizeText("$4.05 and £1")).toBe("4 dollars and 5 cents and 1 pound");
    expect(normalizeText("0.75 GB")).toBe("0 point 7 5 GB");
    expect(normalizeText("10-20 items")).toBe("10 to 20 items");
  });

  it("expands titles and keeps parentheses as quotes", () => {
    expect(normalizeText("Dr. Smith (and Mr. Jones)")).toBe("Doctor Smith «and Mister Jones»");
  });
});

describe("tokenize", () => {
  const vocab = new Map([["a", 43], ["b", 44], [" ", 16]]);

  it("pads with 0 and drops characters outside the vocabulary", () => {
    expect(tokenize("a b#", vocab)).toEqual([0, 43, 16, 44, 0]);
  });

  it("refuses lines longer than the model takes", () => {
    expect(() => tokenize("a".repeat(511), vocab)).toThrow(/too long/);
  });
});

describe("voices", () => {
  it("derives accent and gender from the id", () => {
    expect(voices().find((v) => v.id === "bm_george")).toEqual({ id: "bm_george", name: "George", language: "en-gb", gender: "male", grade: "C" });
  });
});
