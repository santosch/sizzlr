import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadModel as loadKokoro, MODEL_KEY, SAMPLE_RATE, speak } from "./kokoro.ts";
import { z } from "zod";
import { round3 } from "./text.ts";

/** Where models and generated speech are cached; `SIZZLR_CACHE` overrides it. */
export const cacheRoot = () => process.env.SIZZLR_CACHE ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "sizzlr");

/** What the cache keeps about a clip next to its WAV file. */
const speechInfoSchema = z.object({ duration: z.number(), lead: z.number(), speechEnd: z.number() });

export type Speech = { file: string } & z.infer<typeof speechInfoSchema>;

/**
 * Part of every speech cache key. Bump it when text normalisation or phonemes change, so cached
 * lines are spoken again.
 */
const SPEECH_VERSION = 1;

/** Loads the voice model, downloading it into the cache on first use. */
export const loadModel = () => loadKokoro(cacheRoot());

/** 16-bit mono PCM WAV. */
export const encodeWav = (samples: Float32Array, rate = SAMPLE_RATE) => {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
};

/**
 * Where speech starts and ends inside a clip: the first and last 10 ms window louder than
 * about -42 dB. Lets the timeline cut the model's leading and trailing silence.
 */
export const speechBounds = (samples: Float32Array, rate = SAMPLE_RATE) => {
  const win = Math.round(rate / 100);
  const threshold = 0.008;
  const loud: number[] = [];
  for (let i = 0; i < samples.length; i += win) {
    let sum = 0;
    const end = Math.min(samples.length, i + win);
    for (let j = i; j < end; j++) sum += samples[j]! * samples[j]!;
    if (Math.sqrt(sum / (end - i)) > threshold) loud.push(i);
  }
  const duration = samples.length / rate;
  if (loud.length === 0) return { lead: 0, speechEnd: duration };
  return { lead: round3(loud[0]! / rate), speechEnd: round3(Math.min(duration, (loud.at(-1)! + win) / rate)) };
};

type SpeechRequest = { text: string; voice: string; speed: number };

/** Where the cached clip and its measurements for one line live. */
const speechFiles = ({ text, voice, speed }: SpeechRequest) => {
  const dir = join(cacheRoot(), "speech");
  const key = createHash("sha1").update(`${MODEL_KEY}|${SPEECH_VERSION}|${voice}|${speed}|${text}`).digest("hex").slice(0, 20);
  return { dir, file: join(dir, `${key}.wav`), meta: join(dir, `${key}.json`) };
};

/** Whether this line was spoken before and comes from the cache. */
export const isSpoken = (request: SpeechRequest) => {
  const { file, meta } = speechFiles(request);
  return existsSync(file) && existsSync(meta);
};

/** Speech for one line, from the cache when the same voice, speed and text were spoken before. */
export const synthesize = async ({ text, voice, speed }: SpeechRequest): Promise<Speech> => {
  const { dir, file, meta } = speechFiles({ text, voice, speed });
  if (isSpoken({ text, voice, speed })) return { file, ...speechInfoSchema.parse(JSON.parse(await readFile(meta, "utf8"))) };
  const audio = await speak({ text, voice, speed, cacheDir: cacheRoot() });
  const info = { duration: round3(audio.length / SAMPLE_RATE), ...speechBounds(audio) };
  await mkdir(dir, { recursive: true });
  // Written to temporary names first, so an interrupted build never leaves a half-written clip.
  await writeFile(`${file}.tmp`, encodeWav(audio));
  await writeFile(`${meta}.tmp`, JSON.stringify(info));
  await rename(`${file}.tmp`, file);
  await rename(`${meta}.tmp`, meta);
  return { file, ...info };
};
