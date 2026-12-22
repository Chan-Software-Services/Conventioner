export interface Tell {
  pattern: RegExp;
  message: string;
}

export const HYPE_WORDS: string[] = [
  'delv(?:e|es|ed|ing)',
  'tapestr(?:y|ies)',
  'testament',
  'realms?',
  'embark(?:s|ed|ing)?',
  'beacons?',
  'multifaceted',
  'paradigms?',
  'myriad',
  'plethora',
  'meticulous(?:ly)?',
  'intricate(?:ly)?',
  'intricacies',
  'interplay',
  'garner(?:s|ed|ing)?',
  'elevat(?:e|es|ed|ing)',
  'unleash(?:es|ed|ing)?',
  'empower(?:s|ed|ing|ment)?',
  'harness(?:es|ed|ing)?',
  'supercharg(?:e|es|ed|ing)',
  'turbocharg(?:e|es|ed|ing)',
  'seamless(?:ly)?',
  'effortless(?:ly)?',
  'cutting-edge',
  'revolutionary',
  'revolutioni[sz](?:e|es|ed|ing)',
  'transformative',
  'holistic(?:ally)?',
  'next-level',
  'next-generation',
  'world-class',
  'best-in-class',
  'game-chang(?:er|ers|ing)',
  'state-of-the-art',
  'bespoke',
  'synerg(?:y|ies|istic)',
  'leverag(?:e|es|ed|ing)',
  'reimagin(?:e|es|ed|ing)',
  'powerful(?:ly)?',
  'robust(?:ly|ness)?',
  'nestled',
  'unparalleled',
  'unrivall?ed',
  'groundbreaking',
  'streamlin(?:e|es|ed|ing)',
  'hassle-free',
  'innovative(?:ly)?',
  'bolster(?:s|ed|ing)?',
  'elucidat(?:e|es|ed|ing)',
  'democrati[sz](?:e|es|ed|ing)',
  'vibrant(?:ly)?',
  'bustling',
  'unprecedented',
  'cornerstones?',
  'spearhead(?:s|ed|ing)?',
  'showcas(?:e|es|ed|ing)',
];

export const STOCK_PHRASES: string[] = [
  "in today['’]s fast-paced world",
  'unlock the (?:power|potential) of',
  'say goodbye to',
  'join thousands of',
  'trusted by (?:teams|thousands|millions)',
  'imagine a world',
  'look no further',
  'one-stop shop',
  'at your fingertips',
  'in (?:just )?a few clicks',
  "here['’]s the thing",
  'let that sink in',
  'not only\\b[^.!?]{1,80}\\bbut also',
  'the future of [\\w ]{1,40} is here',
  'click here',
  'learn more',
  'get started',
  'take (?:it|your \\w+(?: \\w+)?) to the next level',
];

export const RESIDUE: string[] = [
  '\\bcertainly!',
  '\\bi hope this helps\\b',
  '\\bas an ai\\b',
  '\\bas an? (?:large )?language model\\b',
  '\\blorem ipsum\\b',
  '\\[company name\\]',
  '\\[your name\\]',
  '\\[business name\\]',
  '\\[product name\\]',
  "\\bi['’]d be happy to\\b",
  '\\bgreat question\\b',
];

function wholeWords(alternatives: string[]): RegExp {
  return new RegExp(`\\b(?:${alternatives.join('|')})\\b`, 'i');
}

export const TELLS: Tell[] = [
  {
    pattern: /\u2014/,
    message: 'No em dash in copy: use a hyphen with spaces, a colon, a comma or two sentences.',
  },
  {
    pattern: /\.{3}/,
    message: 'Write the ellipsis character "…" (U+2026), never three full stops.',
  },
  {
    pattern: /\bsuccessfully\b/i,
    message: 'Say what happened in a plain past tense ("Email verified."), without "successfully".',
  },
  {
    pattern: /(?<=^\s*|[\p{L}\p{N})])!(?=[\s"'\u201D\u2019]|$)/u,
    message: 'No exclamation mark in copy: say it plainly and end with a full stop.',
  },
  {
    pattern: /(?![©®™])\p{Extended_Pictographic}|[\u2726-\u274B]|\p{Regional_Indicator}|\u20E3/u,
    message: 'No emoji in copy: say it in words, or draw an icon from src/components/icons.',
  },
  {
    pattern: /(?:^|\s)(?:→|->|⟶|➔|»)\s*$/u,
    message: "No arrow after a link or button's words: the words name where it goes.",
  },
  {
    pattern: wholeWords(HYPE_WORDS),
    message: 'A hype word stands in for a fact: say what the thing does, plainly.',
  },
  {
    pattern: wholeWords(STOCK_PHRASES),
    message: 'A stock phrase fits any product: say what this screen does or where the link goes.',
  },
  {
    pattern: new RegExp(RESIDUE.join('|'), 'i'),
    message: "A chatbot's or a template's leftover is in the copy: write the screen's own words.",
  },
  {
    pattern: /\bai[- ]powered\b|\bpowered by ai\b|\bmagic(?:al|ally)?\b|\bsparkl(?:e|es|ing)\b/i,
    message: 'No "AI-powered", "magic" or sparkle in copy: say what the feature does.',
  },
  {
    pattern: /^\s*#{1,6}\s+\p{L}|\*\*[^*]+\*\*/u,
    message: 'Markdown is not rendered here: remove the "#" or "**".',
  },
];

export const TITLE_RUN =
  /\b[A-Z][a-z]+(?:\s+(?:of|a|an|the|and|or|to|in|on|for|with)?\s*[A-Z][a-z]+)+/g;
