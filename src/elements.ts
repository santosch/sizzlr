import { z } from "zod";
import { scriptSchema, toneSchema } from "./script.ts";

/** A JSON Schema node, as far as the reference below reads it. */
type Node = {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  oneOf?: Node[];
  anyOf?: Node[];
  description?: string;
};

const nodeSchema: z.ZodType<Node> = z.lazy(() =>
  z.looseObject({
    type: z.union([z.string(), z.array(z.string())]).optional(),
    const: z.unknown().optional(),
    enum: z.array(z.unknown()).optional(),
    properties: z.record(z.string(), nodeSchema).optional(),
    required: z.array(z.string()).optional(),
    items: nodeSchema.optional(),
    oneOf: z.array(nodeSchema).optional(),
    anyOf: z.array(nodeSchema).optional(),
    description: z.string().optional(),
  }),
);

const TONES = JSON.stringify(toneSchema.options);

/** A type in TypeScript-like shorthand: `{ label: string, at?: int }[]`; `scene` names its lines `Line[]`. */
const shorthand = (node: Node, scene = false): string => {
  if (node.const !== undefined) return JSON.stringify(node.const);
  if (node.enum) return JSON.stringify(node.enum) === TONES ? "Tone" : node.enum.map((v) => JSON.stringify(v)).join(" | ");
  const variants = node.oneOf ?? node.anyOf;
  if (variants) return variants.map((v) => shorthand(v)).join(" | ");
  if (node.type === "array") return `${node.items ? wrap(shorthand(node.items)) : "unknown"}[]`;
  if (node.type === "integer") return "int";
  if (node.type === "object" || node.properties) {
    const required = new Set(node.required ?? []);
    // Lines look the same in every scene; the reference names them once.
    const fields = Object.entries(node.properties ?? {}).map(([key, inner]) => `${key}${required.has(key) ? "" : "?"}: ${scene && key === "lines" ? "Line[]" : shorthand(inner)}`);
    return `{ ${fields.join(", ")} }`;
  }
  return Array.isArray(node.type) ? node.type.join(" | ") : (node.type ?? "unknown");
};

/** Parentheses around a union, so `[]` applies to all of it; a union inside braces needs none. */
const wrap = (type: string) => {
  let depth = 0;
  const topLevelUnion = [...type].some((ch, i) => {
    if ("{[(".includes(ch)) depth++;
    if ("}])".includes(ch)) depth--;
    return depth === 0 && type.startsWith(" | ", i);
  });
  return topLevelUnion ? `(${type})` : type;
};

/** Timing fields; the reference explains them once instead of under every element. */
const TIMING = /(^|\.)(at|word|[a-zA-Z]+At)$/;

/** Field descriptions worth repeating next to the shorthand, keyed by dotted path. */
const notes = (node: Node, path: string): string[] => {
  const own = node.description && !TIMING.test(path.replace(/\[\]/g, "")) ? [`\`${path}\`: ${node.description}`] : [];
  const inner = node.items ? notes(node.items, `${path}[]`) : [];
  const fields = Object.entries(node.properties ?? {}).flatMap(([key, child]) => (key === "lines" ? [] : notes(child, `${path}.${key}`)));
  return [...own, ...inner, ...fields];
};

/** Markdown listing every element's fields, generated from the script schema. */
export const elementsReference = () => {
  const schema = nodeSchema.parse(z.toJSONSchema(scriptSchema, { io: "input" }));
  const scenes = schema.properties?.scenes?.items?.oneOf ?? [];
  const line = schema.properties?.scenes?.items?.oneOf?.[0]?.properties?.lines?.items;
  if (!line || scenes.length === 0) throw new Error("The script schema has no scene types to describe");
  const blocks = scenes.map((scene) => {
    const type = String(scene.properties?.type?.const);
    const rest = Object.fromEntries(Object.entries(scene.properties ?? {}).filter(([key]) => key !== "type"));
    const body = shorthand({ ...scene, properties: rest }, true);
    const details = notes({ ...scene, properties: rest, description: undefined }, type).map((n) => `- ${n.replace(`${type}.`, "")}`);
    return [`**\`${type}\`** \`${body}\``, ...details].join("\n");
  });
  const intro = [
    `**\`Line\`** \`${shorthand(line)}\``,
    `**\`Tone\`** \`${toneSchema.options.map((t) => JSON.stringify(t)).join(" | ")}\``,
    "Timing: `at` is the index of the scene's line (0-based) on which an item appears; `word` is the word in that line it lands on: the word itself (`\"word\": \"cache\"`, its first occurrence in `text`, case and punctuation ignored; a phrase works too) or its 0-based index in `text` with `==` removed (not in `say`). `subAt`, `captionAt`, `footnoteAt`, `stickerAt` and `zoomOutAt` are line indexes too.",
  ];
  return [...intro, ...blocks].join("\n\n");
};

const START = "<!-- elements:start (generated from the schema by `npm run generate`; do not edit) -->";
const END = "<!-- elements:end -->";

/** The skill with its element reference replaced by a freshly generated one. */
export const withElementsReference = (skill: string) => {
  const from = skill.indexOf(START);
  const to = skill.indexOf(END);
  if (from === -1 || to === -1) throw new Error("SKILL.md has no elements:start/elements:end markers");
  return `${skill.slice(0, from + START.length)}\n\n${elementsReference()}\n\n${skill.slice(to)}`;
};
