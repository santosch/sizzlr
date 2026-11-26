import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

const run = promisify(execFile);
const require = createRequire(import.meta.url);

/** HyperFrames sends usage telemetry unless told not to; sizzlr always tells it not to. */
const env = { ...process.env, DO_NOT_TRACK: "1", HYPERFRAMES_NO_TELEMETRY: "1" };

const bin = () => join(dirname(require.resolve("hyperframes/package.json")), "bin/hyperframes.mjs");

const hyperframes = (args: string[]) => run(process.execPath, [bin(), ...args], { env, maxBuffer: 64 * 1024 * 1024 });

/** Renders the project to an MP4, reporting HyperFrames' progress (0-100) as it goes. */
export const renderVideo = async ({ project, output, quality, fps, onProgress }: { project: string; output: string; quality: string; fps: number; onProgress?: (pct: number) => void }) => {
  const child = spawn(process.execPath, [bin(), "render", project, "-o", output, "-q", quality, "-f", String(fps)], { env, stdio: ["ignore", "pipe", "pipe"] });
  // Kept for the error message; HyperFrames logs a lot, the end is what explains a failure.
  const tail: string[] = [];
  const keep = (line: string) => {
    tail.push(line);
    if (tail.length > 40) tail.shift();
  };
  createInterface({ input: child.stderr }).on("line", keep);
  createInterface({ input: child.stdout }).on("line", (line) => {
    keep(line);
    const progress = /^@hf-progress (\{.*\})$/.exec(line);
    if (progress) onProgress?.(z.object({ pct: z.number() }).parse(JSON.parse(progress[1]!)).pct);
  });
  const code = await new Promise<number | null>((done, fail) => child.on("error", fail).on("close", done));
  if (code !== 0) throw new Error(`HyperFrames render failed (exit ${code}):\n${tail.join("\n")}`);
};

/** Stills of the project at the given times, plus contact sheets that tile them. */
export const snapshot = async ({ project, output, at }: { project: string; output: string; at: number[] }) => {
  // Stills from an earlier run would sit next to the new ones and look current.
  await rm(output, { recursive: true, force: true });
  await hyperframes(["snapshot", project, "--at", at.join(","), "-o", output, "--no-end"]);
  // Long videos get several sheets: contact-sheet-1.jpg, contact-sheet-2.jpg, ...
  return (await readdir(output)).filter((f) => /^contact-sheet(-\d+)?\.jpg$/.test(f)).toSorted().map((f) => join(output, f));
};

const checkSchema = z.object({ name: z.string(), ok: z.boolean(), detail: z.string(), hint: z.string().optional() });

/** The checks of HyperFrames' own doctor that rendering needs; the rest are for its other features. */
const NEEDED = ["FFmpeg", "FFprobe", "Chrome"];

/** FFmpeg, FFprobe and Chrome as HyperFrames sees them, each with its fix for this platform. */
export const renderChecks = async () => {
  // `doctor` exits non-zero when any of its checks fail, including ones sizzlr doesn't need.
  const { stdout } = await hyperframes(["doctor", "--json"]).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
  const { checks } = z.object({ checks: z.array(checkSchema) }).parse(JSON.parse(stdout));
  return NEEDED.map((name) => checks.find((c) => c.name === name) ?? { name, ok: false, detail: "not checked by HyperFrames", hint: undefined });
};
