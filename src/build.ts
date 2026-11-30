import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { assignVoices, loadConfig, type Config } from "./config.ts";
import { compose } from "./compose.ts";
import { addChapters, chapters, poster, subtitles, teaser, transcript } from "./outputs.ts";
import { renderVideo } from "./hyperframes.ts";
import { scriptSchema, type Script } from "./script.ts";
import { plain, round3 } from "./text.ts";
import { parseWith, readJson } from "./json.ts";
import { layout } from "./timeline.ts";
import { isSpoken, synthesize, type Speech } from "./tts.ts";

/** A script file, or a folder holding `script.json`. */
export const scriptPath = (target: string) => (target.endsWith(".json") ? resolve(target) : resolve(target, "script.json"));

/** Reads and validates a script; errors name the file. */
export const readScript = async (file: string): Promise<Script> => parseWith(scriptSchema, await readJson(file), file);

export type BuildResult = Awaited<ReturnType<typeof build>>;

/**
 * Speaks every line, lays the scenes out in time and writes the HyperFrames project next to
 * the script (`<name>.sizzlr/`). Nothing is rendered yet.
 */
export const build = async ({ target, configPath, onProgress }: { target: string; configPath?: string; onProgress?: (done: number, total: number) => void }) => {
  const file = scriptPath(target);
  const scriptDir = dirname(file);
  const script = await readScript(file);
  const config: Config = await loadConfig({ explicit: configPath, scriptDir });
  const cast = assignVoices(script.cast, config.voices);

  const unknown = script.scenes.flatMap((s) => s.lines.filter((l) => !cast[l.who]).map((l) => l.who));
  if (unknown.length > 0) throw new Error(`Lines spoken by someone not in the cast: ${[...new Set(unknown)].join(", ")}`);

  // Progress counts only the lines that need speaking; cached ones cost nothing.
  const request = (line: Script["scenes"][number]["lines"][number]) => ({ text: line.say ?? plain(line.text), voice: cast[line.who]!.voice, speed: cast[line.who]!.speed });
  const fresh = script.scenes.flatMap((s) => s.lines).filter((line) => !isSpoken(request(line))).length;
  let done = 0;
  const speech: Speech[][] = [];
  for (const scene of script.scenes) {
    const clips: Speech[] = [];
    for (const line of scene.lines) {
      const cached = isSpoken(request(line));
      clips.push(await synthesize(request(line)));
      if (!cached) onProgress?.(++done, fresh);
    }
    speech.push(clips);
  }

  const timed = layout(script.scenes, speech);
  const name = basename(file, ".json") === "script" ? basename(scriptDir) : basename(file, ".json");
  const out = join(scriptDir, `${name}.sizzlr`);
  await mkdir(out, { recursive: true });
  const stats = await compose({ script, config, cast, scenes: timed.scenes, total: timed.total, scriptDir, out });
  const timings = timed.scenes.map(({ type, start, end, lines }) => ({ type, start, end, lines: lines.map((l) => ({ who: l.who, start: round3(l.start + l.lead), end: round3(l.start + l.speechEnd), text: l.text })) }));
  await writeFile(join(out, "timings.json"), JSON.stringify({ total: timed.total, scenes: timings }, null, 2));
  return { file, scriptDir, name, out, script, config, cast, scenes: timed.scenes, total: timed.total, spoken: fresh, ...stats };
};

/** Renders a built project, then writes subtitles, transcript, chapters, poster and teaser next to it. */
export const render = async (built: BuildResult, { quality, extras = true, onProgress }: { quality?: string; extras?: boolean; onProgress?: (pct: number) => void } = {}) => {
  const base = join(built.scriptDir, built.name);
  const video = `${base}.mp4`;
  await renderVideo({ project: built.out, output: video, quality: quality ?? built.config.render.quality, fps: built.config.render.fps, onProgress });
  const files = [video];
  if (!extras) return files;
  const list = chapters(built.scenes, built.total);
  await addChapters(video, list);
  await writeFile(`${base}.vtt`, subtitles(built.scenes, built.cast));
  await writeFile(`${base}.transcript.md`, transcript({ title: built.script.title, source: built.script.source, scenes: built.scenes, cast: built.cast, total: built.total }));
  const posterAt = Math.min(built.total - 0.5, (built.scenes[0]?.end ?? 3) - 0.6);
  await poster(video, `${base}.png`, Math.max(0.5, posterAt));
  await teaser(video, `${base}.gif`, Math.min(10, built.total));
  return [...files, `${base}.vtt`, `${base}.transcript.md`, `${base}.png`, `${base}.gif`];
};
