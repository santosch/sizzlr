import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { packageRoot } from "../src/compose.ts";
import { elementsReference, withElementsReference } from "../src/elements.ts";

describe("elementsReference", () => {
  it("names shared types once and keeps nested fields", () => {
    const reference = elementsReference();
    expect(reference).toContain("**`decisions`** `{ heading: string, items: { topic: string, after: string, why?: string, at?: int, word?: string | int }[], lines?: Line[] }`");
    expect(reference).toContain("tone?: Tone");
    expect(reference).toContain("custom?: boolean, lines?: int");
  });

  it("is up to date in SKILL.md (run `npm run generate`)", async () => {
    const skill = await readFile(join(packageRoot, "skills/sizzlr/SKILL.md"), "utf8");
    expect(withElementsReference(skill)).toBe(skill);
  });
});
