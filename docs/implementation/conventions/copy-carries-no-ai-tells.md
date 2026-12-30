---
layer: implementation
kind: convention
describes:
  - front-end/eslint/copyTells.ts
  - front-end/eslint/properNames.ts
  - front-end/eslint/smells.ts
  - front-end/src/__tests__/theLintRefusesAiSmells.test.ts
---

# Copy carries no AI tells

**The words a screen says carry none of the tells that read as machine-written, and `lint:check` fails a front-end change that adds one it reads.**
The tells are a short list of marks (an em dash, an exclamation mark, an emoji, an arrow after a link's words) and of words and phrases that fit any product, so a vendor market's copy says what the screen does in plain words.
They are refused by a local ESLint plugin, `smells`, in [`front-end/eslint/smells.ts`](../../../front-end/eslint/smells.ts), wired in [`front-end/eslint.config.ts`](../../../front-end/eslint.config.ts) as the object `app/copy-carries-no-ai-tells`, and proved by [`theLintRefusesAiSmells.test.ts`](../../../front-end/src/__tests__/theLintRefusesAiSmells.test.ts), which lints a seeded hit of each tell, and a clean twin of it, with the config itself.
The rules hold Conventioner's own style and never judge who wrote a line: a person's em dash is refused as a model's is.

## The tells

`smells/no-copy-tell` reports each tell once per text, with the message below.
It reads a template's text and its attributes (but the ones in `NON_COPY_ATTRIBUTES` of [`smells.ts`](../../../front-end/eslint/smells.ts), such as `class`, `id`, `name`, `type`, `style`, `href` and `to`, and any `data-*`), and a string or template literal of a script, in a `.vue` or a `.ts` file; an import's path, a property's key and the literals of a bound `:class`, `:key` or `:data-*` are not copy.
The tells are in [`copyTells.ts`](../../../front-end/eslint/copyTells.ts), and an entity such as `&rarr;` is read as the character it draws.

| Tell                                                             | Message                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| an em dash                                                       | No em dash in copy: use a hyphen with spaces, a colon, a comma or two sentences.     |
| three full stops                                                 | Write the ellipsis character "…" (U+2026), never three full stops.                   |
| "successfully"                                                   | Say what happened in a plain past tense ("Email verified."), without "successfully". |
| an exclamation mark after a letter or digit, or starting a text  | No exclamation mark in copy: say it plainly and end with a full stop.                |
| an emoji, or a Dingbats sparkle                                  | No emoji in copy: say it in words, or draw an icon from src/components/icons.        |
| `→`, `->`, `⟶`, `➔` or `»` ending a text, after a space or alone | No arrow after a link or button's words: the words name where it goes.               |
| a hype word                                                      | A hype word stands in for a fact: say what the thing does, plainly.                  |
| a stock phrase                                                   | A stock phrase fits any product: say what this screen does or where the link goes.   |
| a chatbot's or a template's leftover                             | A chatbot's or a template's leftover is in the copy: write the screen's own words.   |
| "AI-powered", "magic" or "sparkle"                               | No "AI-powered", "magic" or sparkle in copy: say what the feature does.              |
| a Markdown heading hash or `**bold**`                            | Markdown is not rendered here: remove the "#" or "\*\*".                             |

The exclamation tell reads a "!" only after a letter, a digit or a closing parenthesis, or at the start of a text with only whitespace before it (as after an interpolation, `{{ name }} !`), and before a space, a quote or the end, so `!==`, `!important` and `!` before a name stay free; a doubled `!!` passes too, and review reads it.
The emoji tell reads a Unicode pictograph (`Extended_Pictographic`), a character from U+2726 to U+274B, a regional indicator, two of which spell a flag, and the keycap mark U+20E3, and leaves the symbols `©`, `®` and `™` free.

## Where it applies

- **The rules apply to the `.ts`, `.mts`, `.tsx` and `.vue` files under `src/`**, but `src/__tests__/`; the component library under `src/dev/` is included, except by `smells/sentence-case`.
- **Tests and E2E specs are outside**, since each quotes the copy it asserts, and a spec that asserts a screen's words reads them as the screen says them.
- **`front-end/eslint/` is outside**, since its lists hold every banned word.
- **A true exception** is written with its reason: in a script as `// eslint-disable-next-line smells/no-copy-tell -- <reason>` on the line above the text, and in a template as `<!-- eslint-disable smells/no-copy-tell -- <reason> -->` before the element and `<!-- eslint-enable smells/no-copy-tell -->` after it, since a next-line comment placed straight above words on a line of their own misses them; it is a lint directive that [the comment check](code-holds-no-comments.md) does not count, and that review reads with its reason.

## Sentence case

`smells/sentence-case` refuses a Title Case run that is not a proper name, in the same texts the tells are read in, wired as the object `app/sentence-case` on the same files but `src/dev/`, where the component library shows names and labels as a reader of the library sees them.
A run is a capitalised word (a capital and then small letters, `A` to `Z`) followed by one or more capitalised words, each of which may follow one of "of", "a", "an", "the", "and", "or", "to", "in", "on", "for" or "with", with any whitespace between them read as one space: "Tier Setup", "Save Form" and "Back to Market Setup" are runs, while "Export PNG" is not, since an acronym is all capitals, and "Save the form" is not, since only its first word is capitalised.
The regular expression is `TITLE_RUN` in [`copyTells.ts`](../../../front-end/eslint/copyTells.ts).

A run passes when [`properNames.ts`](../../../front-end/eslint/properNames.ts) lists it, exactly: `PROPER_NAMES` is a sorted list of `{ run, is }`, where `run` is the text as it is written and `is` says what it names ("a page and a tab", "a Google product"), for a reader to judge the entry.
The rule reads only `run`.
The list holds exact runs, never single names, so that a name that is in everyday use ("Add", "Row", "Select") cannot excuse "Delete Row": the run "Back to Select" is on the list because it names the Select tool, and it excuses nothing else.

To add a name, add its whole run to `PROPER_NAMES` in sorted order, with an `is` that says what it names, and add the run to no other place; a new run that is a heading or a button's words is not a name, and is written in sentence case instead.
A true exception outside a name is written the same way: `// eslint-disable-next-line smells/sentence-case -- <reason>` in a script, and in a template `<!-- eslint-disable smells/sentence-case -- <reason> -->` and `<!-- eslint-enable smells/sentence-case -->` around the element.

## The two other bans

Both are set in the object `app/copy-carries-no-ai-tells`, beside `smells/no-copy-tell`.

- **`smells/no-decorative-icon`** refuses an import whose last path segment is `Icon` and then `Sparkle`, `Sparkles`, `Magic`, `MagicWand`, `Wand` or `Ai`, in any case and with or without `.vue`, and a file of such a name being linted: the app's icons draw an action or a state, never a feeling.
  A star or a robot stays free, since a rating or the Discord bot may draw one honestly.
  A sparkle drawn as an inline `<svg>` path has no name to read, so no lint catches it: a new icon is a component under [`src/components/icons`](../../../front-end/src/components/icons) ([ADR 0015](../../adr/0015-the-app-owns-its-components.md)), and review reads it by name.
- **`vue/no-restricted-class`**, eslint-plugin-vue's own rule with `/eyebrow|kicker|overline|pretitle/`, refuses a template's static class, or the literal name of a bound one, that holds one of those four words, the names a small line above a heading goes by.

## The lists and where they come from

The hype words, the stock phrases and the leftovers are borrowed from two MIT-licensed lists, each licence kept beside the code:

- Taste Skill's `skills/taste-skill/references/copy-tells.md`, from `Leonxlnx/taste-skill` at `bada7b70`, with its licence in [`LICENSE-taste-skill.txt`](../../../front-end/eslint/LICENSE-taste-skill.txt);
- `styles/ai-tells/OverusedVocabulary.yml` and `OverusedVocabularyVerbs.yml` of `tbhb/vale-ai-tells`, at `51f646e3`, with its licence in [`LICENSE-vale-ai-tells.txt`](../../../front-end/eslint/LICENSE-vale-ai-tells.txt).

They are trimmed to the words a vendor market's plain copy never uses literally.
Generic adjectives and verbs that product copy can use literally were left out: significant, notable, crucial, vital, dynamic, comprehensive, meaningful, granular, actionable, sophisticated, exceptional, remarkable, scalable, versatile, navigate, foster, genuine and evolving.
"Unlock" alone is not banned, since a setup can be locked, and it is a tell only in "unlock the power of" and "unlock the potential of".
"Simply", "honest", "truly" and "please" are not banned either: they are context tells, and copy uses "please" plainly ("Please try again.").

## What stays with review

A lint reads strings, so the tells that need a reader are review's: an invented specific (a number, a name or a claim no data holds), a contrast frame ("not just X, but Y") that is not the stock one, a voice that is the same on every screen, and a control that does nothing.
Reviewing the per-state screens of a UI check is where they are read.
