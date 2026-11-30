import { readFile } from "node:fs/promises";
import { z } from "zod";

/** Checks a value against a schema; the error names the file and lists every problem. */
export const parseWith = <T>(schema: z.ZodType<T>, value: unknown, file: string) => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${file}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
};

/** Reads a JSON file; a syntax error names the file. */
export const readJson = async (file: string): Promise<unknown> => {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
};
