import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { match } from "ts-pattern";
import { scriptSchema, type Scene, type Script } from "./script.ts";
import { markedWords, markerCount, normalizeWord, plain, sum, wordIndex } from "./text.ts";

export type Finding = { level: "error" | "warning"; where: string; message: string };

/** Speech runs at about three words per second at the default speeds. */
const WORDS_PER_SECOND = 2.9;
const MAX_LINE_WORDS = 26;
/** Characters of code that fit the code card's width at its font size. */
const MAX_CODE_CHARS = { landscape: 90, portrait: 52 };
/** A punch headline that starts later than this word of its line leaves the screen empty too long. */
const PUNCH_LATEST_WORD = 4;

const where = (i: number, scene: Scene) => `scenes[${i}] (${scene.type})`;

/** How many items a scene shows, and how many it comfortably holds. */
const crowding = (scene: Scene): [number, number] | undefined =>
  match(scene)
    .with({ type: "stats" }, (s): [number, number] => [s.items.length, 3])
    .with({ type: "decisions" }, (s): [number, number] => [s.items.length, 5])
    .with({ type: "table" }, (s): [number, number] => [s.rows.length, 7])
    .with({ type: "chips" }, (s): [number, number] => [s.items.length, 7])
    .with({ type: "checks" }, (s): [number, number] => [s.items.length, 4])
    .with({ type: "todo" }, (s): [number, number] => [s.items.length, 6])
    .with({ type: "layers" }, (s): [number, number] => [s.items.length, 4])
    .with({ type: "chain" }, (s): [number, number] => [s.nodes.length, 6])
    .with({ type: "code" }, (s): [number, number] => [s.code.length, 10])
    .otherwise(() => undefined);

/** Line indexes (`at`, `…At`, a punch's `line`) a scene refers to. */
const refs = (scene: Scene): number[] => {
  const ats: (number | undefined)[] = [];
  const collect = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value)) {
        if (key === "lines") continue;
        if ((key === "at" || key === "line" || key.endsWith("At")) && typeof inner === "number") ats.push(inner);
        else collect(inner);
      }
  };
  collect(scene);
  return ats.filter((n): n is number => n !== undefined);
};

/** Every `word` anchor in a scene with the line it points into, including custom scenes' data-word. */
const wordRefs = (scene: Scene): { path: string; at: number; word: number | string }[] => {
  const found: { path: string; at: number; word: number | string }[] = [];
  const collect = (value: unknown, path: string) => {
    if (Array.isArray(value)) return value.forEach((inner, i) => collect(inner, `${path}[${i}]`));
    if (!value || typeof value !== "object") return;
    const record = Object.fromEntries(Object.entries(value));
    const word = record.word;
    if (typeof word === "string" || typeof word === "number") found.push({ path, at: typeof record.at === "number" ? record.at : 0, word });
    for (const [key, inner] of Object.entries(record)) if (key !== "lines") collect(inner, `${path}.${key}`);
  };
  collect(scene, "");
  if (scene.type === "custom") {
    for (const tag of scene.html.match(/<[^>]*\sdata-word\s*=[^>]*>/g) ?? []) {
      const word = /data-word\s*=\s*["']([^"']*)["']/.exec(tag)?.[1] ?? "";
      const at = Number(/data-at\s*=\s*["']?(\d+)/.exec(tag)?.[1] ?? 0);
      found.push({ path: ".html", at, word: /^\d+$/.test(word) ? Number(word) : word });
    }
  }
  return found;
};

/** Fields where `==` means something else (code, Mermaid arrows, HTML) or is never shown (`say`). */
const NOT_SHOWN_AS_TEXT = new Set(["code", "mermaid", "html", "css", "render", "say", "file", "image"]);

/** Paths of on-screen texts that leave a ==mark== open. */
const openMarkers = (value: unknown, path: string): string[] => {
  if (typeof value === "string") return markerCount(value) % 2 === 1 ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((inner, i) => openMarkers(inner, `${path}[${i}]`));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => (NOT_SHOWN_AS_TEXT.has(key) ? [] : openMarkers(inner, `${path}.${key}`)));
};

/** Where each word of a punch headline is spoken in its line, the way the punch scene places them. */
const punchWordIndexes = (text: string, line: string) => {
  const spoken = plain(line).split(/\s+/).filter(Boolean).map(normalizeWord);
  let cursor = 0;
  return markedWords(text).map((w) => {
    const found = spoken.findIndex((sw, k) => k >= cursor && sw === normalizeWord(w.w));
    if (found !== -1) cursor = found + 1;
    return { word: w.w, at: found };
  });
};

const wordCount = (scene: Scene) => sum(scene.lines.map((l) => plain(l.say ?? l.text).split(/\s+/).length));

/** Rough length of one scene, from its word count or its hold. */
const sceneSeconds = (s: Scene) => wordCount(s) / WORDS_PER_SECOND + (s.type === "chapter" ? s.hold : 0.3);

/** Rough length of the video, from word counts and chapter holds. */
export const estimateSeconds = (script: Script) => sum(script.scenes.map(sceneSeconds));

/** Checks a script against the schema and the element catalogue's rules. */
export const lint = (raw: unknown, scriptDir: string): { script?: Script; findings: Finding[]; length?: { seconds: number; longest: string[] } } => {
  const parsed = scriptSchema.safeParse(raw);
  if (!parsed.success) {
    return { findings: parsed.error.issues.map((issue) => ({ level: "error", where: issue.path.join(".") || "script", message: issue.message })) };
  }
  const script = parsed.data;
  const findings: Finding[] = [];
  const add = (level: Finding["level"], at: string, message: string) => findings.push({ level, where: at, message });

  script.scenes.forEach((scene, i) => {
    scene.lines.forEach((line, li) => {
      if (!script.cast[line.who]) add("error", `${where(i, scene)}.lines[${li}]`, `"${line.who}" is not in the cast`);
      const words = plain(line.say ?? line.text).split(/\s+/).length;
      if (words > MAX_LINE_WORDS) add("warning", `${where(i, scene)}.lines[${li}]`, `${words} words; split lines over ${MAX_LINE_WORDS} words`);
    });
    for (const path of openMarkers(scene, where(i, scene))) add("error", path, "unpaired `==`; marks open and close with `==` on both sides");
    for (const ref of wordRefs(scene)) {
      // An `at` past the last line lands on the last line, as it does in the build.
      const at = Math.min(ref.at, scene.lines.length - 1);
      const line = scene.lines[at];
      if (!line) continue;
      const count = plain(line.text).split(/\s+/).filter(Boolean).length;
      const index = wordIndex(line.text, ref.word);
      if (index === -1) add("error", `${where(i, scene)}${ref.path}`, `"${ref.word}" is not in line ${at}: "${plain(line.text)}"`);
      else if (index >= count) add("warning", `${where(i, scene)}${ref.path}`, `word ${index} is past the end of line ${at} (${count} words); it lands on the last word`);
    }
    for (const at of refs(scene)) if (at >= Math.max(1, scene.lines.length)) add("warning", where(i, scene), `refers to line ${at}, but the scene has ${scene.lines.length} line(s)`);
    if (scene.lines.length === 0 && scene.type !== "chapter") add("warning", where(i, scene), "has no lines; nothing is said while it is on screen");
    const crowd = crowding(scene);
    if (crowd && crowd[0] > crowd[1]) {
      const advice = scene.type === "code" ? "split it over two scenes; never drop or merge real lines to fit" : "split the scene";
      add("warning", where(i, scene), `${crowd[0]} ${scene.type === "code" ? "lines" : "items"}; keep it to ${crowd[1]} or ${advice}`);
    }

    match(scene)
      .with({ type: "chart" }, (s) => {
        if (s.unit && /^(px|pt|em|rem|%)$/.test(s.unit.trim())) add("warning", where(i, scene), `charts are for measured values (time, memory, size, cost), not "${s.unit}"`);
        const values = s.categories.flatMap((c) => c.values).length;
        if (values < 2 && !s.limit) add("warning", where(i, scene), `${values} value(s) is something to say, not to chart`);
        if (s.stack && s.kind !== "bar") add("error", where(i, scene), "`stack` only works with bar charts");
      })
      .with({ type: "shot" }, (s) => {
        const file = isAbsolute(s.image) ? s.image : resolve(scriptDir, s.image);
        if (!existsSync(file)) add("error", where(i, scene), `image not found: ${s.image}`);
      })
      .with({ type: "custom" }, (s) => {
        if (/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(s.html) || /url\(\s*["']?(https?:)?\/\//i.test(s.css ?? "")) {
          add("error", where(i, scene), "custom scenes cannot load anything from the network; put files next to the script");
        }
      })
      .with({ type: "code" }, (s) => {
        if (s.code.every((c) => c.kind === "ctx")) add("warning", where(i, scene), "no added or removed lines; is this the change?");
        const max = MAX_CODE_CHARS[script.format];
        s.code.forEach((c, ci) => {
          if (c.text.length > max) add("warning", `${where(i, scene)}.code[${ci}]`, `${c.text.length} characters runs off the card (about ${max} fit); drop indentation or wrap it where a formatter would`);
        });
      })
      .with({ type: "table" }, (s) => {
        const width = s.columns?.length ?? s.rows[0]?.cells.length;
        s.rows.forEach((r, ri) => {
          if (r.cells.length !== width) add("error", `${where(i, scene)}.rows[${ri}]`, `${r.cells.length} cells, but the table has ${width} columns`);
        });
      })
      .with({ type: "punch" }, (s) => {
        const line = s.lines[s.line ?? 0];
        if (!line) return;
        const placed = punchWordIndexes(s.text, line.text);
        const missing = placed.filter((p) => p.at === -1).map((p) => p.word);
        if (missing.length > 0) add("warning", where(i, scene), `punch words not spoken in its line: ${missing.join(", ")}; they appear together instead of word by word`);
        const first = placed.find((p) => p.at !== -1);
        if (first && first.at > PUNCH_LATEST_WORD) add("warning", where(i, scene), `the punch starts on word ${first.at} of its line, so the screen is empty until then; open the line with it`);
      })
      .otherwise(() => undefined);

    if (i >= 2 && script.scenes[i - 1]!.type === scene.type && script.scenes[i - 2]!.type === scene.type && scene.type !== "chapter") {
      add("error", where(i, scene), `third ${scene.type} scene in a row; vary the elements`);
    } else if (i >= 1 && script.scenes[i - 1]!.type === scene.type && !["chapter", "chart"].includes(scene.type)) {
      add("warning", where(i, scene), `two ${scene.type} scenes in a row`);
    }
  });

  const members = Object.entries(script.cast);
  if (members.length > 1) {
    for (const [id, member] of members) {
      if (!member.gender && !member.voice) add("warning", `cast.${id}`, `${member.name} has no gender or voice, so the voice is whichever comes next and may not fit the name; set "gender"`);
    }
  }

  const seconds = Math.round(estimateSeconds(script));
  const limit = script.maxSeconds ?? (script.format === "portrait" ? 60 : 120);
  const longest = script.scenes
    .map((s, i) => ({ at: where(i, s), seconds: sceneSeconds(s) }))
    .toSorted((a, b) => b.seconds - a.seconds)
    .slice(0, 3)
    .map((s) => `${s.at} ${Math.round(s.seconds)} s`);
  if (seconds > limit) add("warning", "script", `about ${seconds} s, over the ${limit} s target; cut lines or set maxSeconds`);
  const hasChapters = script.scenes.some((s) => s.type === "chapter");
  if (seconds > 150 && !hasChapters) add("warning", "script", "videos over two and a half minutes read better with chapter scenes");
  return { script, findings, length: { seconds, longest } };
};
