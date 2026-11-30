#!/usr/bin/env node
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { setGlobalDispatcher, EnvHttpProxyAgent } from "undici";
import { z } from "zod";
import { build, render, scriptPath } from "./build.ts";
import { packageRoot } from "./compose.ts";
import { configSchema } from "./config.ts";
import { renderChecks, snapshot } from "./hyperframes.ts";
import { init } from "./init.ts";
import { readJson } from "./json.ts";
import { lint } from "./lint.ts";
import { scriptSchema } from "./script.ts";
import { timeAt, type TimedScene } from "./timeline.ts";
import { genderOf, voices } from "./kokoro.ts";
import { cacheRoot, loadModel } from "./tts.ts";

const HELP = `sizzlr: plans and pull requests as two-voice review videos

Usage
  sizzlr init [--global] [--force] [--no-skill] [--no-config]
                                 install the agent skill and write sizzlr.config.json
  sizzlr lint <script>           check a script before building it
  sizzlr build <script>          speak the lines and write the HyperFrames project
  sizzlr snapshot <script> [--at 1.5,4,9 | 3:1,3:1:merge]
                                 build, then save stills as a contact sheet (default: one
                                 still per scene); --at takes seconds, or scene:line for
                                 the end of a line and scene:line:word just after a word
  sizzlr render <script> [--quality draft|standard|high] [--no-extras]
                                 build and render the MP4, subtitles, transcript,
                                 poster and GIF teaser next to the script
  sizzlr voices                  list the available voices
  sizzlr schema [--out <dir>]    print or write the JSON schemas
  sizzlr doctor                  check Node.js, FFmpeg, Chrome and the voice model

<script> is a script.json, or a folder holding one.
Options: --config <file> picks a config instead of the nearest sizzlr.config.json;
--version (-v) prints the version, --help (-h) this help.`;

/** Node's fetch ignores HTTPS_PROXY on its own; the voice model download goes through it. */
if (process.env.HTTPS_PROXY ?? process.env.https_proxy) setGlobalDispatcher(new EnvHttpProxyAgent());

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string" },
    at: { type: "string" },
    quality: { type: "string" },
    out: { type: "string" },
    global: { type: "boolean", default: false },
    force: { type: "boolean", default: false },
    "no-skill": { type: "boolean", default: false },
    "no-config": { type: "boolean", default: false },
    "no-extras": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
    version: { type: "boolean", short: "v", default: false },
  },
});

const [command, target] = positionals;
const show = (file: string) => relative(process.cwd(), file) || ".";

/**
 * Progress on stderr: one updating line in a terminal, otherwise a line per tenth, so agents
 * reading the output can tell slow work from a hang.
 */
const progress = (describe: (done: number, total: number) => string) => {
  let printed = -1;
  return (done: number, total: number) => {
    if (process.stderr.isTTY) {
      process.stderr.write(`\r  ${describe(done, total)}${done === total ? "\n" : ""}`);
      return;
    }
    const tenth = Math.floor((done / total) * 10);
    if (tenth === printed) return;
    printed = tenth;
    process.stderr.write(`  ${describe(done, total)}\n`);
  };
};

/**
 * A `--at` entry in seconds ("12.5"), or a place in the script: "3:1" is the end of scene 3's
 * line 1, when everything that line reveals is on screen; "3:1:merge" is just after that word.
 */
const stillTime = (scenes: TimedScene[], spec: string) => {
  if (!spec.includes(":")) return Number(spec);
  const [si, li, word] = spec.split(":");
  const scene = scenes[Number(si)];
  const line = scene?.lines[Number(li)];
  if (!scene || !line) throw new Error(`--at ${spec}: no line ${li} in scene ${si}`);
  if (word === undefined) return Number((line.start + line.speechEnd - 0.05).toFixed(2));
  return Number((timeAt(scene, Number(li), /^\d+$/.test(word) ? Number(word) : word) + 0.5).toFixed(2));
};

const needTarget = () => {
  if (target) return target;
  console.error(`sizzlr ${command}: which script? Pass a script.json or a folder holding one.`);
  process.exit(2);
};

const runLint = async (file: string) => {
  const { findings, length } = lint(await readJson(file), dirname(file));
  for (const f of findings) console.log(`${f.level === "error" ? "error  " : "warning"} ${f.where}: ${f.message}`);
  if (length) console.log(`About ${length.seconds} s. Longest: ${length.longest.join(", ")}`);
  const errors = findings.filter((f) => f.level === "error").length;
  console.log(findings.length === 0 ? "No findings." : `${errors} error(s), ${findings.length - errors} warning(s)`);
  return errors;
};

const runBuild = async () => {
  const file = scriptPath(needTarget());
  if (!existsSync(file)) throw new Error(`No script at ${show(file)}`);
  if ((await runLint(file)) > 0) process.exit(1);
  const started = Date.now();
  const built = await build({ target: file, configPath: values.config, onProgress: progress((done, total) => `speaking line ${done}/${total}`) });
  const lines = built.scenes.reduce((n, s) => n + s.lines.length, 0);
  console.log(`Built ${show(built.out)}: ${built.scenes.length} scenes, ${built.total.toFixed(1)} s, in ${((Date.now() - started) / 1000).toFixed(0)} s (${built.spoken} lines spoken, ${lines - built.spoken} from the cache)`);
  for (const member of Object.values(built.cast)) console.log(`  ${member.name}${member.role ? ` (${member.role})` : ""}: ${member.voice}, ${genderOf(member.voice)}`);
  return built;
};

const schemas = () => ({
  "script.schema.json": z.toJSONSchema(scriptSchema, { io: "input" }),
  "config.schema.json": z.toJSONSchema(configSchema, { io: "input" }),
});

/** One line of `doctor`'s report, with the fix when the check failed; returns whether it passed. */
const line = ({ name, ok, detail, hint }: { name: string; ok: boolean; detail: string; hint?: string }) => {
  console.log(`${ok ? "✓" : "✗"} ${name.padEnd(8)} ${detail}`);
  if (!ok && hint) console.log(`  ${"".padEnd(8)} ${hint}`);
  return ok;
};

const commands: Record<string, () => Promise<void>> = {
  init: async () => {
    const { written, skipped } = await init({ root: process.cwd(), global: values.global, force: values.force, skill: !values["no-skill"], config: !values["no-config"] });
    for (const file of written) console.log(`wrote   ${show(file)}`);
    for (const file of skipped) console.log(`exists  ${show(file)} (--force overwrites)`);
    console.log("\nAsk your agent: \"Make a sizzlr video of this PR.\"");
  },
  lint: async () => {
    const errors = await runLint(scriptPath(needTarget()));
    if (errors > 0) process.exit(1);
  },
  build: async () => {
    await runBuild();
  },
  snapshot: async () => {
    const built = await runBuild();
    const at = values.at ? values.at.split(",").map((spec) => stillTime(built.scenes, spec)) : built.scenes.map((s) => Number(Math.max(s.start + 0.3, s.end - 0.4).toFixed(2)));
    // Stills at chosen times get their own folder, so the per-scene sheet stays.
    const sheets = await snapshot({ project: built.out, output: join(built.out, values.at ? "snapshots-at" : "snapshots"), at });
    for (const sheet of sheets) console.log(`Contact sheet: ${show(sheet)}`);
  },
  render: async () => {
    const built = await runBuild();
    const started = Date.now();
    const rendering = progress((pct) => `rendering ${pct}%`);
    const files = await render(built, { quality: values.quality, extras: !values["no-extras"], onProgress: (pct) => rendering(pct, 100) });
    console.log(`Rendered in ${((Date.now() - started) / 1000).toFixed(0)} s:`);
    for (const file of files) console.log(`  ${show(file)}`);
  },
  voices: async () => {
    for (const voice of voices()) console.log(`${voice.id.padEnd(12)} ${voice.name.padEnd(10)} ${voice.language.padEnd(6)} ${voice.gender.padEnd(7)} grade ${voice.grade}`);
  },
  schema: async () => {
    const all = schemas();
    if (!values.out) {
      console.log(JSON.stringify(all["script.schema.json"], null, 2));
      return;
    }
    await mkdir(values.out, { recursive: true });
    for (const [name, schema] of Object.entries(all)) await writeFile(join(values.out, name), JSON.stringify(schema, null, 2) + "\n");
    console.log(`Wrote ${Object.keys(all).join(", ")} to ${show(values.out)}`);
  },
  doctor: async () => {
    const major = Number(process.versions.node.split(".")[0]);
    const results = [line({ name: "Node.js", ok: major >= 22, detail: process.version, hint: "sizzlr needs Node.js 22 or newer: https://nodejs.org" })];
    for (const check of await renderChecks()) results.push(line(check));
    const started = Date.now();
    const model = await loadModel().then(
      () => ({ ok: true, detail: `ready in ${((Date.now() - started) / 1000).toFixed(1)} s, cached in ${cacheRoot()}` }),
      (error: unknown) => ({ ok: false, detail: error instanceof Error ? error.message : String(error) }),
    );
    results.push(line({ name: "Voices", ...model, hint: "The model comes from huggingface.co on first use; check the network or HTTPS_PROXY." }));
    if (results.includes(false)) process.exit(1);
  },
};

const main = async () => {
  if (values.version) {
    const pkg = z.object({ version: z.string() }).parse(JSON.parse(await readFile(join(packageRoot, "package.json"), "utf8")));
    console.log(pkg.version);
    return;
  }
  const run = command ? commands[command] : undefined;
  if (values.help || !run) {
    console.log(HELP);
    if (command && !run && !values.help) process.exit(2);
    return;
  }
  await run();
};

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
