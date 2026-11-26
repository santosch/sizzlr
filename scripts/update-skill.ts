import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { packageRoot } from "../src/compose.ts";
import { withElementsReference } from "../src/elements.ts";

/** Regenerates the element reference inside the skill from the script schema. */
const file = join(packageRoot, "skills/sizzlr/SKILL.md");
await writeFile(file, withElementsReference(await readFile(file, "utf8")));
console.log("Updated the element reference in skills/sizzlr/SKILL.md");
