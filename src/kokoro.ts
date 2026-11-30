import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { InferenceSession } from "onnxruntime-web";
import { z } from "zod";

/**
 * Kokoro-82M in Node on onnxruntime-web (WebAssembly), which needs no native binaries and no
 * install script. Text normalisation and phoneme fixes follow kokoro-js (Apache-2.0,
 * github.com/hexgrad/kokoro).
 */

const REPO = "onnx-community/Kokoro-82M-v1.0-ONNX";
/** Pinned so a change on Hugging Face never changes how a video sounds. */
const REVISION = "1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const MODEL_FILE = "onnx/model_quantized.onnx";
/** Names the model file and revision; part of every speech cache key. */
export const MODEL_KEY = `${REPO}@${REVISION.slice(0, 7)}/${MODEL_FILE}`;
/** Kokoro speaks at 24 kHz. */
export const SAMPLE_RATE = 24000;
const STYLE_SIZE = 256;
const MAX_TOKENS = 510;

/** Voice ids and Kokoro's own quality grade; the id says the accent (a/b) and gender (f/m). */
const VOICE_GRADES = {
  af_heart: "A", af_bella: "A-", af_nicole: "B-", af_aoede: "C+", af_kore: "C+", af_sarah: "C+",
  af_alloy: "C", af_nova: "C", af_sky: "C-", af_jessica: "D", af_river: "D",
  am_fenrir: "C+", am_michael: "C+", am_puck: "C+", am_echo: "D", am_eric: "D", am_liam: "D",
  am_onyx: "D", am_santa: "D-", am_adam: "F+",
  bf_emma: "B-", bf_isabella: "C", bf_alice: "D", bf_lily: "D",
  bm_fable: "C", bm_george: "C", bm_lewis: "D+", bm_daniel: "D",
} satisfies Record<string, string>;

const isVoice = (id: string): id is keyof typeof VOICE_GRADES => Object.hasOwn(VOICE_GRADES, id);

/** The gender a voice id names (its second letter). */
export const genderOf = (id: string) => (id.charAt(1) === "f" ? "female" : "male");

/** Every voice with its accent, gender and grade. */
export const voices = () =>
  Object.entries(VOICE_GRADES).map(([id, grade]) => ({
    id,
    name: id.charAt(3).toUpperCase() + id.slice(4),
    language: id.startsWith("a") ? "en-us" : "en-gb",
    gender: genderOf(id),
    grade,
  }));

/** Downloads one file of the pinned model revision into `dir` unless it is there already. */
const fetchFile = async (dir: string, file: string) => {
  const target = join(dir, file);
  if (existsSync(target)) return target;
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${file}`;
  process.stderr.write(`  downloading ${file} from Hugging Face (once)\n`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Downloading ${url} failed: ${response.status} ${response.statusText}`);
  await mkdir(dirname(target), { recursive: true });
  const partial = `${target}.${process.pid}.part`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  await rename(partial, target);
  return target;
};

const tokenizerSchema = z.object({ model: z.object({ vocab: z.record(z.string(), z.number()) }) });

type Model = { session: InferenceSession; vocab: Map<string, number>; dir: string };

let modelPromise: Promise<Model> | undefined;

/** Loads the model once per process; the first call downloads it (~90 MB) into `cacheDir`. */
export const loadModel = (cacheDir: string) => {
  modelPromise ??= (async () => {
    const dir = join(cacheDir, "models", REPO, REVISION.slice(0, 7));
    const [modelPath, tokenizerPath] = [await fetchFile(dir, MODEL_FILE), await fetchFile(dir, "tokenizer.json")];
    const ort = await import("onnxruntime-web");
    ort.env.wasm.numThreads = Math.min(availableParallelism(), 8);
    const session = await ort.InferenceSession.create(await readFile(modelPath), { executionProviders: ["wasm"] });
    const { vocab } = tokenizerSchema.parse(JSON.parse(await readFile(tokenizerPath, "utf8"))).model;
    return { session, vocab: new Map(Object.entries(vocab)), dir };
  })();
  return modelPromise;
};

/** "1990s" → "19 90s", "3:05" → "3 oh 5". */
const speakNumber = (text: string) => {
  if (text.includes(".")) return text;
  if (text.includes(":")) {
    const [hours, minutes] = text.split(":").map(Number);
    if (minutes === 0) return `${hours} o'clock`;
    return minutes! < 10 ? `${hours} oh ${minutes}` : `${hours} ${minutes}`;
  }
  const year = parseInt(text.slice(0, 4), 10);
  if (year < 1100 || year % 1000 < 10) return text;
  const left = text.slice(0, 2);
  const right = parseInt(text.slice(2, 4), 10);
  const plural = text.endsWith("s") ? "s" : "";
  if (year % 1000 >= 100 && right === 0) return `${left} hundred${plural}`;
  if (year % 1000 >= 100 && right < 10) return `${left} oh ${right}${plural}`;
  return `${left} ${right}${plural}`;
};

/** "$4.05" → "4 dollars and 5 cents". */
const speakMoney = (text: string) => {
  const dollar = text.startsWith("$");
  const bill = dollar ? "dollar" : "pound";
  const amount = text.slice(1);
  if (isNaN(Number(amount))) return `${amount} ${bill}s`;
  if (!amount.includes(".")) return `${amount} ${bill}${amount === "1" ? "" : "s"}`;
  const [whole = "", fraction = ""] = amount.split(".");
  const coins = parseInt(fraction.padEnd(2, "0"), 10);
  const [one, many] = dollar ? ["cent", "cents"] : ["penny", "pence"];
  const coin = coins === 1 ? one : many;
  return `${whole} ${bill}${whole === "1" ? "" : "s"} and ${coins} ${coin}`;
};

/** "0.75" → "0 point 7 5". */
const speakDecimal = (text: string) => {
  const [whole, fraction = ""] = text.split(".");
  return `${whole} point ${fraction.split("").join(" ")}`;
};

/** Spells out what the phonemizer would read wrong: titles, years, times, money, decimals, acronyms. */
export const normalizeText = (text: string) =>
  text
    .replace(/[‘’]/g, "'")
    .replace(/«/g, "“")
    .replace(/»/g, "”")
    .replace(/[“”]/g, '"')
    .replace(/\(/g, "«")
    .replace(/\)/g, "»")
    .replace(/、/g, ", ")
    .replace(/。/g, ". ")
    .replace(/！/g, "! ")
    .replace(/，/g, ", ")
    .replace(/：/g, ": ")
    .replace(/；/g, "; ")
    .replace(/？/g, "? ")
    .replace(/[^\S \n]/g, " ")
    .replace(/ {2,}/g, " ")
    .replace(/(?<=\n) +(?=\n)/g, "")
    .replace(/\bD[Rr]\.(?= [A-Z])/g, "Doctor")
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, "Mister")
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, "Miss")
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, "Mrs")
    .replace(/\betc\.(?! [A-Z])/gi, "etc")
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, speakNumber)
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, speakMoney)
    .replace(/\d*\.\d+/g, speakDecimal)
    .replace(/(?<=\d)-(?=\d)/g, " to ")
    .replace(/(?<=\d)S/g, " S")
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, "s")
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, "-"))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, "-")
    .trim();

/** Runs of punctuation pass through to the model as they are; only the words between are phonemized. */
const PUNCTUATION = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

/** Text to the phoneme string Kokoro reads, in American (`a…` voices) or British English. */
export const phonemize = async (text: string, voice: string) => {
  const { phonemize: espeak } = await import("phonemizer");
  const american = voice.startsWith("a");
  const normalized = normalizeText(text);
  const parts: { text: string; punctuation: boolean }[] = [];
  let last = 0;
  for (const match of normalized.matchAll(PUNCTUATION)) {
    if (last < match.index) parts.push({ text: normalized.slice(last, match.index), punctuation: false });
    if (match[0].length > 0) parts.push({ text: match[0], punctuation: true });
    last = match.index + match[0].length;
  }
  if (last < normalized.length) parts.push({ text: normalized.slice(last), punctuation: false });
  const spoken = await Promise.all(parts.map(async (p) => (p.punctuation ? p.text : (await espeak(p.text, american ? "en-us" : "en")).join(" "))));
  const phonemes = spoken
    .join("")
    .replace(/kəkˈoːɹoʊ/g, "kˈoʊkəɹoʊ")
    .replace(/kəkˈɔːɹəʊ/g, "kˈəʊkəɹəʊ")
    .replace(/ʲ/g, "j")
    .replace(/r/g, "ɹ")
    .replace(/x/g, "k")
    .replace(/ɬ/g, "l")
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, " ")
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, "z");
  return (american ? phonemes.replace(/(?<=nˈaɪn)ti(?!ː)/g, "di") : phonemes).trim();
};

/** Phonemes to token ids, padded with 0 on both sides; characters outside the vocabulary are dropped. */
export const tokenize = (phonemes: string, vocab: Map<string, number>) => {
  const ids = [...phonemes].flatMap((ch) => {
    const id = vocab.get(ch);
    return id === undefined ? [] : [id];
  });
  if (ids.length > MAX_TOKENS) throw new Error(`A line is too long for one breath (${ids.length} phonemes, at most ${MAX_TOKENS}); split it.`);
  return [0, ...ids, 0];
};

const styleCache = new Map<string, Float32Array>();

const voiceStyles = async (dir: string, voice: string) => {
  const cached = styleCache.get(voice);
  if (cached) return cached;
  const bytes = await readFile(await fetchFile(dir, `voices/${voice}.bin`));
  const styles = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  styleCache.set(voice, styles);
  return styles;
};

/** Speaks one line: mono samples at {@link SAMPLE_RATE}. */
export const speak = async ({ text, voice, speed, cacheDir }: { text: string; voice: string; speed: number; cacheDir: string }) => {
  if (!isVoice(voice)) throw new Error(`Unknown voice "${voice}". Run \`sizzlr voices\` to list them.`);
  const { session, vocab, dir } = await loadModel(cacheDir);
  const ids = tokenize(await phonemize(text, voice), vocab);
  const styles = await voiceStyles(dir, voice);
  // Each voice holds one style vector per input length.
  const row = Math.min(ids.length - 2, styles.length / STYLE_SIZE - 1) * STYLE_SIZE;
  const { Tensor } = await import("onnxruntime-web");
  const { waveform } = await session.run({
    input_ids: new Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new Tensor("float32", styles.slice(row, row + STYLE_SIZE), [1, STYLE_SIZE]),
    speed: new Tensor("float32", Float32Array.of(speed), [1]),
  });
  if (!waveform || !(waveform.data instanceof Float32Array)) throw new Error("Kokoro returned no waveform");
  return waveform.data;
};
