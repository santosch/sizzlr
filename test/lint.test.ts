import { describe, expect, it } from "vitest";
import { lint } from "../src/lint.ts";

const base = (scenes: unknown[], extra: Record<string, unknown> = {}) => ({ title: "T", cast: { a: { name: "A" } }, scenes, ...extra });
const say = (text = "A short line.") => [{ who: "a", text }];
const messages = (raw: unknown) => lint(raw, process.cwd()).findings.map((f) => `${f.level}: ${f.message}`);

describe("lint", () => {
  it("passes a clean script", () => {
    expect(messages(base([{ type: "punch", text: "Hi", lines: say("Hi there.") }, { type: "outro", title: "Bye", lines: say() }]))).toEqual([]);
  });

  it("reports schema errors", () => {
    expect(messages(base([{ type: "punch" }]))[0]).toMatch(/^error/);
  });

  it("catches speakers outside the cast", () => {
    expect(messages(base([{ type: "punch", text: "Hi", lines: [{ who: "zed", text: "Hello." }] }]))).toContain('error: "zed" is not in the cast');
  });

  it("warns on long lines and late references", () => {
    const long = Array.from({ length: 30 }, () => "word").join(" ");
    const found = messages(base([{ type: "chips", heading: "H", items: [{ label: "x", at: 3 }], lines: say(long) }]));
    expect(found.some((m) => m.includes("30 words"))).toBe(true);
    expect(found.some((m) => m.includes("refers to line 3"))).toBe(true);
  });

  it("checks words of late references against the last line, and a punch's line", () => {
    const found = messages(base([
      { type: "chips", heading: "H", items: [{ label: "x", at: 3, word: "cache" }], lines: say("One two.") },
      { type: "punch", text: "Hi", line: 4, lines: say("Hi.") },
    ]));
    expect(found).toContain('error: "cache" is not in line 0: "One two."');
    expect(found.some((m) => m.includes("refers to line 4"))).toBe(true);
  });

  it("flags charts of style values and single numbers", () => {
    const chart = { type: "chart", heading: "Font", unit: "px", categories: [{ label: "Body", values: [16] }], lines: say() };
    const found = messages(base([chart]));
    expect(found.some((m) => m.includes('not "px"'))).toBe(true);
    expect(found.some((m) => m.includes("1 value(s)"))).toBe(true);
  });

  it("errors on three scenes of one type in a row", () => {
    const chip = { type: "chips", heading: "H", items: [{ label: "x" }], lines: say() };
    const found = messages(base([chip, chip, chip]));
    expect(found).toContain("warning: two chips scenes in a row");
    expect(found).toContain("error: third chips scene in a row; vary the elements");
  });

  it("blocks network access from custom scenes", () => {
    const found = messages(base([{ type: "custom", html: '<img src="https://example.com/a.png">', lines: say() }]));
    expect(found[0]).toMatch(/^error: custom scenes cannot load/);
  });

  it("finds a word anchor by the word itself and errors when the line lacks it", () => {
    const chips = (word: string | number) => ({ type: "chips", heading: "H", items: [{ label: "x", word }], lines: say("The cold start is gone.") });
    expect(messages(base([chips("cold start")]))).toEqual([]);
    expect(messages(base([chips("Gone")]))).toEqual([]);
    expect(messages(base([chips("warm")]))).toContain('error: "warm" is not in line 0: "The cold start is gone."');
    expect(messages(base([chips(9)])).some((m) => m.includes("past the end of line 0"))).toBe(true);
  });

  it("checks data-word in custom scenes", () => {
    const html = '<div data-at="0" data-word="later">x</div>';
    expect(messages(base([{ type: "custom", html, lines: say("Now.") }]))).toContain('error: "later" is not in line 0: "Now."');
  });

  it("warns when a cast of two leaves gender and voice open", () => {
    const cast = { a: { name: "Max", gender: "male" }, b: { name: "Ava" } };
    const found = messages(base([{ type: "punch", text: "Hi", lines: say("Hi there.") }], { cast }));
    expect(found.filter((m) => m.includes("no gender or voice"))).toHaveLength(1);
  });

  it("always reports the estimated length", () => {
    expect(lint(base([{ type: "punch", text: "Hi", lines: say("Hi there.") }]), process.cwd()).length?.seconds).toBeGreaterThan(0);
  });

  it("errors when a table row has the wrong number of cells", () => {
    const table = { type: "table", heading: "Exit codes", columns: ["Code", "Means"], rows: [{ cells: ["0", "ok"] }, { cells: ["4", "not found", "extra"] }], lines: say() };
    expect(messages(base([table]))).toContain("error: 3 cells, but the table has 2 columns");
  });

  it("reports missing screenshots", () => {
    expect(messages(base([{ type: "shot", image: "missing.png", lines: say() }]))).toContain("error: image not found: missing.png");
  });

  it("warns when the script runs long", () => {
    const line = Array.from({ length: 20 }, () => "word").join(" ");
    const scenes = Array.from({ length: 12 }, (_, i) => ({ type: i % 2 ? "punch" : "title", ...(i % 2 ? { text: "x" } : { title: "x" }), lines: [say(line)[0], say(line)[0]] }));
    expect(messages(base(scenes, { maxSeconds: 60 })).some((m) => m.includes("over the 60 s target"))).toBe(true);
  });

  it("errors on unpaired highlight markers but not on code or Mermaid", () => {
    const found = messages(base([
      { type: "punch", text: "Search, ==finally fast.", lines: say("Search, finally fast.") },
      { type: "diagram", mermaid: "flowchart LR\n  A ==> B", lines: say() },
    ]));
    expect(found).toEqual(["error: unpaired `==`; marks open and close with `==` on both sides"]);
  });

  it("warns on code lines too wide for the card", () => {
    const code = { type: "code", heading: "H", file: "a.ts", code: [{ kind: "add", text: "x".repeat(95) }], lines: say() };
    expect(messages(base([code]))).toContain("warning: 95 characters runs off the card (about 90 fit); drop indentation or wrap it where a formatter would");
  });

  it("warns when a punch lands late or isn't spoken", () => {
    const late = { type: "punch", text: "Search, finally fast.", lines: say("Today I want to tell you about search, finally fast.") };
    expect(messages(base([late])).some((m) => m.includes("starts on word 7"))).toBe(true);
    const unspoken = { type: "punch", text: "Edge cache", lines: say("We cache results at the edge.") };
    expect(messages(base([unspoken])).some((m) => m.includes("not spoken in its line: cache"))).toBe(true);
  });
});
