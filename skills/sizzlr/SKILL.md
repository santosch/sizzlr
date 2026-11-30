---
name: sizzlr
description: Turn a plan, pull request or design doc into a short narrated review video (MP4) with two local voices, animated scenes, real code and real numbers. Use when someone says "make a video of this PR", "sizzlr this", "explainer video for this plan", "video walkthrough", or wants a summary people will actually watch. Runs fully locally with no API keys.
---

# sizzlr

You write a `script.json`: what is said, who says it, and which element is on screen while they
say it. The `sizzlr` CLI turns it into voices, scenes and an MP4. Your job is the script.

Run the CLI with `npx -y sizzlr@0 <command>` (or `sizzlr <command>` when it is installed).

## 1. Read the source, pick what matters

Read the whole plan, or the whole PR: description, diff, review comments, test output. For a PR,
fetch it yourself with the GitHub tools you have, or:

- `gh pr view <n> --json title,body,comments,reviews,files` (plain `gh pr view --comments` fails
  on some repositories)
- `gh pr diff <n>`, and `gh pr diff <n> --name-only` for the file list
- `gh api repos/<owner>/<repo>/pulls/<n>/comments --jq '.[] | {path, line, user: .user.login, body}'`
  for review threads on lines of code
- PRs it replaces or links to, when the test results or screenshots live there

Pick what a reviewer or teammate must take away: the problem, the change, the decisions worth a
second look, the evidence, what is still open.

**Big PRs** (dozens of files, many commits): read the description and the file list first, then
the files that carry the change. Generated code, lockfiles, licence audits, renames and config
boilerplate rarely belong in the video. Pick three to five things and say in the hand-over what
you left out.

**Plans and design docs:** read the plan, then what it refers to: the code it changes or describes,
the issues it links. Pick the claim, the evidence for it, the decisions and the options rejected,
the risks, and what comes in which order. A plan that is partly built can be checked against what
exists; where they differ, say so. The reviewer may doubt the plan, but on screen and in speech,
doubts are questions or named risks, and facts still come from the source. Example numbers in a
plan (a sample log line, a sizing guess) are not measurements: say so, or leave them out.

**When the description and the code disagree, the code wins.** Show what the code does, and name
the mismatch as an open item and in your hand-over, since the author will want to fix it.

**Screenshots** come from the source (the PR description, the plan, files in the repo). Leave out
any that show personal or customer data such as names or email addresses.

**Every fact, number, name and code line on screen or in speech comes from the source.** No
rounding that changes meaning, no invented benchmarks, file names, UI labels or quotes. Code on
screen is copied from the diff. A UI illustration only shows what the source describes.

## 2. Length and format

| Style | Cast | Length | Good for |
| --- | --- | --- | --- |
| Dialogue | reviewer + author | 30-90 s per PR, up to 2-3 min for a big one | PRs, rule and design changes |
| Infomercial (`"theme": "dark"`) | host + sceptic | 45-75 s | measurable wins: speed, size, cost, crashes |
| Walkthrough | reviewer + author | 2-10 min, in chapters | plans, specs, big features |
| Short (`"format": "portrait"`) | one narrator | 30-60 s | chat apps, phones |

Long is fine when the content needs it; set `maxSeconds`. Over two and a half minutes, use 3-8
`chapter` scenes and end with what is open or next. Speech runs about three words per second plus
a little per scene; `sizzlr lint` prints the estimate and the longest scenes every time, so check
it against the table before the first build. A small PR (a handful of files) is 6-8 scenes and
about 200 spoken words.

## 3. The element catalogue

Pick by purpose. Each element has a job and things it is never used for. When nothing fits, use
fewer elements, or `custom`; never a wrong one.

| `type` | Use when | Never for |
| --- | --- | --- |
| `punch` | the first 3-5 s: the problem or the claim in under 8 words | a summary |
| `title` | a calm start: what this is, in one line | |
| `big` | one striking measured number (`countFrom` counts up to it) | counts nobody cares about |
| `shot` | a real screenshot exists: zoom into 1-3 regions with `focus` | invented screens |
| `compare` | before/after of a layout or copy change, as a UI illustration with a verdict per panel | a real screen you could screenshot instead |
| `code` | the 2-10 lines of the diff that are the change | whole files, boilerplate |
| `chain` | an order of steps, an escalation, a call chain | lists without an order |
| `diagram` | a structure with branches: flowchart, sequence, state machine, entities (Mermaid) | a straight line of steps (`chain`) |
| `layers` | levels that build on each other: tiers, permissions, fallbacks | unrelated items |
| `chart` | measured values with a real gap: time, memory, size, cost, counts over time (`kind`: `bar`, `line`, `area`); `limit` for a threshold | config values, font sizes, pixel values, one number |
| `stats` | 2-3 headline numbers | more than 3 |
| `checks` | what was verified: tests, errors, gaps; a `sticker` for the one awkward truth | |
| `decisions` | 2-5 "check this" choices: topic, decision, why | trivia |
| `table` | key → value or situation → behaviour in 2-3 columns, up to 7 rows: exit codes, config options, what happens when | measured values (`chart`, `stats`), choices with a why (`decisions`) |
| `chips` | what is included, 3-7 short labels | |
| `todo` | what is next, later or still open | |
| `chapter` | each chapter of a video over two and a half minutes | short videos |
| `outro` | the last line; the stamp lands on the last word | |
| `custom` | nothing above fits, or the user asks for something specific | anything above does the job |

Two scenes of the same type in a row is a smell; three is an error.

What fits on screen: `stats` and `checks` values of a few characters ("214", "1.8 s", "~1.3 MB");
`chain` up to 6 nodes of one to four words each; `code` lines up to about 90 characters, 52 in portrait (lint
warns). Snapshots show what doesn't fit; lint can't see everything.

### `punch`

The words of `text` land one by one as they are spoken in the scene's first line (or `line`), so
the line should open with them: `"text": "Search, ==finally fast.=="` with the line "Search,
finally fast. Give me two minutes." Lint warns when they are spoken late or not at all.

### `code`

Copy the lines from the diff. You may drop leading indentation and break a long line where a
formatter would; never change a token. Two distant parts of one file can share a card with a
`ctx` line `// …` between them. In a new file every line is added: mark only the lines that are the
point as `add` and the rest `ctx`. Code from a plan or a design (not a diff) is all `ctx`; lint's
"no added or removed lines" warning doesn't apply there. Lines with a later `at` wait dimmed until
they are spoken. Over 10 lines, split the card over two scenes; never drop a real line to fit.

### `table`

Rows of two or three columns, first column the key: an exit code and what it means, a situation
and what the system does. `columns` are optional headers. A cell is a string, or `{ "text": "throws",
"tone": "bad" }` to colour an outcome. Give each row `at` and `word` on its key as it is spoken, so
rows arrive one by one.

### `shot`

Crop the screenshot to about 16:9 (the browser frame is landscape; a tall image is cut off) and
leave out personal data. `focus` regions are fractions of the image: `x`, `y` from the top left,
`w`, `h` as its share of the width and height. The camera zooms to each region in turn, as close
as the region fits; a big region barely zooms, so pick small ones or set `zoom`. Check zooms with
`snapshot --at`.

### `diagram`

`mermaid` holds Mermaid source. A node appears when the first two words of its label (of three
letters or more) are spoken in a row, or its only such word; so say the labels as they are
written. Nodes nobody names appear in order across the scene. Edges draw once both their nodes are
on screen, with their labels. Keep it to 4-9 nodes with short labels; `flowchart LR` fits a
landscape video, `flowchart TD` a portrait one. Name a node in the scene's first line, or the
canvas stays empty until someone does. Check the reveals with `snapshot --at`.

### `custom`

`html` is your own markup for the scene, `css` is scoped to it, and both can use the theme's
tokens: `var(--bg)` (the background), `--surface`, `--ink`, `--muted`, `--line`, `--accent`,
`--second`, `--good`, `--warn`, `--bad`, `--highlight`, `--sans`, `--mono`. Animate with attributes, not scripts:

- `data-at="1"` appears on line 1 of the scene; `data-word="cache"` on that word in it (or
  `data-word="4"`, its fifth word).
- `data-anim`: `fade`, `slide` (default), `pop`, or `draw` (SVG strokes with `pathLength="1"`).

For motion that attributes can't express, `render` is the body of a function `(t, root)` called
on every frame with the scene's time in seconds; set styles from `t`, never from the clock. Nothing
may load from the network; put images next to the script and reference them relatively
(`<img src="logo.png">`): the build copies every local `src` into the project.

### Fields of every element

Generated from the schema; `sizzlr schema` prints the full JSON Schema.

<!-- elements:start (generated from the schema by `npm run generate`; do not edit) -->

**`Line`** `{ who: string, text: string, say?: string, pauseAfter?: number, punch?: boolean }`

**`Tone`** `"plain" | "good" | "warn" | "bad" | "accent" | "hatch"`

Timing: `at` is the index of the scene's line (0-based) on which an item appears; `word` is the word in that line it lands on: the word itself (`"word": "cache"`, its first occurrence in `text`, case and punctuation ignored; a phrase works too) or its 0-based index in `text` with `==` removed (not in `say`). `subAt`, `captionAt`, `footnoteAt`, `stickerAt` and `zoomOutAt` are line indexes too.

**`title`** `{ kicker?: string, title: string, subtitle?: string, lines?: Line[] }`

**`punch`** `{ text: string, tone?: Tone, line?: int, sub?: string, subAt?: int, lines?: Line[] }`
- `line`: Line whose words the punch text lands on

**`big`** `{ kicker?: string, value: number | string, countFrom?: number, countDuration?: number, prefix?: string, suffix?: string, tone?: Tone, label?: string, footnote?: string, at?: int, word?: string | int, footnoteAt?: int, lines?: Line[] }`

**`chart`** `{ heading: string, kind?: "bar" | "line" | "area", unit?: string, max?: number, stack?: boolean, series?: { name: string, tone?: Tone }[], categories: { label: string, values: number[], labels?: string[], tones?: Tone[], at?: int, word?: string | int }[], limit?: { value: number, label: string, at?: int }, note?: { text: string, at?: int }, stagger?: number, lines?: Line[] }`
- `stack`: Stack a category's values (bars only)
- `categories[].values`: Measured values, one per series; the axis starts at 0
- `categories[].labels`: Display text per value, e.g. '3,062 ms'

**`shot`** `{ image: string, url?: string, heading?: string, focus?: { at?: int, word?: string | int, x: number, y: number, w: number, h: number, label?: string, tone?: Tone, zoom?: number }[], zoomOutAt?: int, lines?: Line[] }`
- `image`: Path to a PNG or JPEG, relative to the script
- `url`: Text in the browser frame's address bar
- `focus[].x`: Left edge as a fraction of the image width (0-1)
- `focus[].y`: Top edge as a fraction of the image height (0-1)
- `focus[].w`: Width as a fraction of the image width
- `focus[].h`: Height as a fraction of the image height
- `focus[].zoom`: Camera zoom; by default as close as the region fits, at most 2.4

**`compare`** `{ heading: string, panels: { label: string, at?: int, word?: string | int, blocks: ({ kind: "page", text: string, size: number, annot?: string } | { kind: "card", text: string, size: number, annot?: string, custom?: boolean, lines?: int } | { kind: "text", text: string } | { kind: "button", text: string, primary?: boolean })[], verdicts?: { text: string, tone: Tone, at: int }[] }[], lines?: Line[] }`

**`stats`** `{ heading: string, items: { value: string, label: string, tone?: Tone, at?: int, word?: string | int }[], lines?: Line[] }`

**`chips`** `{ heading: string, items: { label: string, at?: int, word?: string | int }[], lines?: Line[] }`

**`code`** `{ heading: string, file: string, code: { kind?: "add" | "del" | "ctx", text: string, at?: int, word?: string | int }[], callouts?: { text: string, at?: int, word?: string | int }[], lines?: Line[] }`

**`checks`** `{ heading: string, items: { value: string, label: string, tone?: Tone, at?: int, word?: string | int, sticker?: string, stickerAt?: int }[], lines?: Line[] }`

**`decisions`** `{ heading: string, items: { topic: string, after: string, why?: string, at?: int, word?: string | int }[], lines?: Line[] }`

**`table`** `{ heading: string, columns?: string[], rows: { cells: (string | { text: string, tone: Tone })[], at?: int, word?: string | int }[], lines?: Line[] }`
- `columns`: Column headers; leave them out when the rows speak for themselves
- `rows[].cells`: One text per column; `{ text, tone }` colours a cell

**`todo`** `{ heading: string, items: { label: string, tag?: string, at?: int, word?: string | int }[], lines?: Line[] }`

**`chain`** `{ heading: string, nodes: { label: string, kicker?: string, note?: string, tone?: Tone, at?: int, word?: string | int }[], caption?: string, captionAt?: int, lines?: Line[] }`

**`layers`** `{ heading: string, items: { title: string, who: string, badge?: string, at?: int, word?: string | int }[], caption?: string, captionAt?: int, lines?: Line[] }`

**`chapter`** `{ title: string, hold?: number, lines?: Line[] }`

**`outro`** `{ title: string, subtitle?: string, stamp?: string, lines?: Line[] }`

**`diagram`** `{ heading?: string, mermaid: string, lines?: Line[] }`
- `mermaid`: Mermaid source: flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, ...

**`custom`** `{ html: string, css?: string, render?: string, lines?: Line[] }`
- `html`: Scene markup; elements with data-at / data-word / data-anim appear as they are spoken
- `css`: Scoped to this scene; may use the theme tokens such as var(--accent)
- `render`: Body of a function (t, root) called with the scene time on every frame

<!-- elements:end -->

## 4. Write the lines

- Spoken English, short sentences, one idea per line, 6-22 words (lint warns over 26).
- Numbers as they are spoken in `say` when the digits read badly: `"text": "p95 is 1,840 ms"`,
  `"say": "p ninety-five is eighteen hundred forty milliseconds"`. Also acronyms and names:
  `"say": "Sizzler"`.
- Humour comes from the second voice: the reviewer doubts, the author answers. One running joke
  beats five. Mock the code, the warning count, the size; never a person.
- `"punch": true` zooms and shakes the scene on the line's first word. 1-3 per video.
- `pauseAfter` (seconds) adds a beat after a punchline; 0.2-0.4 is plenty.

## 5. Make it land on the words

Each scene holds the lines spoken while it is on screen. `at` on an item is the index of the
scene's line on which it appears; `word` picks the word in that line: write the word itself
(`"word": "cache"`, its first occurrence in the line's `text`; a phrase like `"word": "cold
start"` works too), so you never count. Lint errors when the word isn't in the line. List items
(nodes, rows, items, code lines, callouts, focus regions, panels, categories) take `word` too;
`limit`, `note`, `verdicts` and the `…At` fields take a line index only. Put each item on the word that introduces it, and give every
scene something that appears on its first line, so it never starts empty. Mark the one phrase per heading that matters with `==double equals==`; it gets
a marker stroke, and punctuation may follow it (`==this==.`).

## 6. Cast

```json
"cast": {
  "rev": { "name": "Max", "role": "Reviewer", "gender": "male" },
  "auth": { "name": "Ava", "role": "Author", "gender": "female" }
}
```

Give every member a `gender` that fits the name: each gets the first free voice of that gender in
the project's `sizzlr.config.json`, and two speakers never share one. A cast with two of the same
gender needs two voices of it in the config's `voices`. The build prints who speaks
with which voice. Leave `voice` out unless asked; `sizzlr voices` lists them.

## 7. Check the facts, then build, look and render

1. Fact check: write `FACTCHECK.md` next to the script, listing every number, name and code line
   in the script with the line of the source it comes from. Fix or drop anything without a source.
   This step catches real mistakes; don't skip it.
2. `sizzlr lint <dir>`: fix every error, read every warning.
3. `sizzlr snapshot <dir>`: builds the project (the first build speaks every line, a few minutes
   for a long script; later builds reuse the speech) and writes a contact sheet with one still
   near the end of each scene. Look at it: nothing overlapping or cut off, every scene showing its
   element. Things that move don't show at the end of a scene: check `shot` zooms, `punch` words
   and `diagram` reveals with `sizzlr snapshot <dir> --at 4:1,4:2:merge,20`. `4:1` is the end of
   scene 4's line 1 (everything that line reveals is on screen), `4:2:merge` just after the word
   "merge" in line 2, `20` is seconds. These stills go to their own sheet in `snapshots-at/`;
   `timings.json` in `<name>.sizzlr/` lists when each scene and line starts and ends.
4. `sizzlr render <dir>`: writes `<name>.mp4`, `.vtt` subtitles, `.transcript.md`, a `.png`
   poster and a `.gif` teaser next to the script. `<name>` is the folder's name for a `script.json`, otherwise the file's name.

Build and render print progress as they go; the build says how many lines it spoke and how many
came from the cache. Rendering takes about one and a half to three times the video's length on an
otherwise idle machine, more when other renders run. Hand over the MP4 with two lines on what it covers, what it leaves out, and any
place where the source contradicts itself. If the user wants it somewhere (a PR comment, a chat, a
shared folder), take it there with the tools you have. Don't commit the outputs, `FACTCHECK.md` or
the `<name>.sizzlr/` folder unless asked.

## Script skeleton

```json
{
  "$schema": "https://raw.githubusercontent.com/santosch/sizzlr/main/schema/script.schema.json",
  "version": 1,
  "title": "What this video is about",
  "source": "PR #123",
  "cast": { "rev": { "name": "Max", "role": "Reviewer", "gender": "male" }, "auth": { "name": "Ava", "role": "Author", "gender": "female" } },
  "scenes": [
    { "type": "punch", "text": "The ==claim==, short.", "lines": [{ "who": "rev", "text": "The claim, short. And then the rest of the line." }] },
    { "type": "outro", "title": "Where to read more", "lines": [{ "who": "auth", "text": "..." }] }
  ]
}
```

Examples: https://github.com/santosch/sizzlr/tree/main/examples
