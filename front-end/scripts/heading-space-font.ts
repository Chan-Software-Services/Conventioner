import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const UNITS_PER_EM = 1000;
const SPACE_ADVANCE = 278;
const MERGE_ONE = {
  headFlags: 2059,
  lowestReadablePixels: 8,
  ascender: 910,
  descender: -267,
  lineGap: 0,
  xHeight: 493,
  capHeight: 679,
  subscript: [650, 600, 0, 75],
  superscript: [650, 600, 0, 350],
  strikeoutSize: 50,
  strikeoutPosition: 295,
  underlinePosition: -75,
  underlineThickness: 50,
  regular: 0x40,
};
const FAMILY = 'Conventioner Heading Space';
const NAMES: [number, string][] = [
  [1, FAMILY],
  [2, 'Regular'],
  [3, `${FAMILY} Regular`],
  [4, FAMILY],
  [5, 'Version 1.000'],
  [6, 'ConventionerHeadingSpace-Regular'],
];
const NOTDEF_BOX = { width: SPACE_ADVANCE, height: MERGE_ONE.capHeight };

type Field = ['u8' | 'u16' | 'i16' | 'u32', number];

function packed(fields: Field[]): Buffer {
  const sizes = { u8: 1, u16: 2, i16: 2, u32: 4 };
  const bytes = Buffer.alloc(fields.reduce((length, [kind]) => length + sizes[kind], 0));
  let at = 0;
  for (const [kind, value] of fields) {
    if (kind === 'u8') bytes.writeUInt8(value, at);
    if (kind === 'u16') bytes.writeUInt16BE(value, at);
    if (kind === 'i16') bytes.writeInt16BE(value, at);
    if (kind === 'u32') bytes.writeUInt32BE(value, at);
    at += sizes[kind];
  }
  return bytes;
}

function each(kind: Field[0], values: number[]): Field[] {
  return values.map((value) => [kind, value]);
}

function notdefOutline(): Buffer {
  const { width, height } = NOTDEF_BOX;
  return packed([
    ['i16', 1],
    ...each('i16', [0, 0, width, height]),
    ['u16', 3],
    ['u16', 0],
    ...each('u8', [1, 1, 1, 1]),
    ...each('i16', [0, 0, width, 0]),
    ...each('i16', [0, height, 0, -height]),
  ]);
}

function head(): Buffer {
  return packed([
    ['u32', 0x00010000],
    ['u32', 0x00010000],
    ['u32', 0],
    ['u32', 0x5f0f3cf5],
    ['u16', MERGE_ONE.headFlags],
    ['u16', UNITS_PER_EM],
    ...each('u32', [0, 0, 0, 0]),
    ...each('i16', [0, 0, NOTDEF_BOX.width, NOTDEF_BOX.height]),
    ['u16', 0],
    ['u16', MERGE_ONE.lowestReadablePixels],
    ['i16', 2],
    ['i16', 0],
    ['i16', 0],
  ]);
}

function hhea(): Buffer {
  return packed([
    ['u32', 0x00010000],
    ...each('i16', [MERGE_ONE.ascender, MERGE_ONE.descender, MERGE_ONE.lineGap]),
    ['u16', SPACE_ADVANCE],
    ...each('i16', [0, 0, NOTDEF_BOX.width, 1, 0, 0]),
    ...each('i16', [0, 0, 0, 0]),
    ['i16', 0],
    ['u16', 2],
  ]);
}

function maxp(): Buffer {
  return packed([['u32', 0x00010000], ...each('u16', [2, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])]);
}

function hmtx(): Buffer {
  return packed([
    ['u16', SPACE_ADVANCE],
    ['i16', 0],
    ['u16', SPACE_ADVANCE],
    ['i16', 0],
  ]);
}

function cmap(): Buffer {
  const subtableAt = 4 + 2 * 8;
  const ends = [0x20, 0xa0, 0xffff];
  const subtable = packed([
    ['u16', 4],
    ['u16', 16 + ends.length * 8],
    ['u16', 0],
    ...each('u16', [ends.length * 2, 4, 1, 2]),
    ...each('u16', ends),
    ['u16', 0],
    ...each('u16', ends),
    ...each('u16', [(1 - 0x20) & 0xffff, (1 - 0xa0) & 0xffff, 1]),
    ...each('u16', [0, 0, 0]),
  ]);
  return Buffer.concat([
    packed([
      ['u16', 0],
      ['u16', 2],
      ...each('u16', [0, 3]),
      ['u32', subtableAt],
      ...each('u16', [3, 1]),
      ['u32', subtableAt],
    ]),
    subtable,
  ]);
}

function os2(): Buffer {
  return packed([
    ['u16', 3],
    ['i16', SPACE_ADVANCE],
    ...each('u16', [400, 5, 0]),
    ...each('i16', MERGE_ONE.subscript),
    ...each('i16', MERGE_ONE.superscript),
    ...each('i16', [MERGE_ONE.strikeoutSize, MERGE_ONE.strikeoutPosition, 0]),
    ...each('u8', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ...each('u32', [0b11, 0, 0, 0]),
    ...each('u8', [...Buffer.from('CONV', 'latin1')]),
    ...each('u16', [MERGE_ONE.regular, 0x20, 0xa0]),
    ...each('i16', [MERGE_ONE.ascender, MERGE_ONE.descender, MERGE_ONE.lineGap]),
    ...each('u16', [MERGE_ONE.ascender, -MERGE_ONE.descender]),
    ...each('u32', [1, 0]),
    ...each('i16', [MERGE_ONE.xHeight, MERGE_ONE.capHeight]),
    ...each('u16', [0, 0x20, 0]),
  ]);
}

function post(): Buffer {
  return packed([
    ['u32', 0x00030000],
    ['u32', 0],
    ...each('i16', [MERGE_ONE.underlinePosition, MERGE_ONE.underlineThickness]),
    ...each('u32', [0, 0, 0, 0, 0]),
  ]);
}

function name(): Buffer {
  const texts = NAMES.map(([, text]) => Buffer.from(text, 'utf16le').swap16());
  let at = 0;
  const records = NAMES.map(([id], index) => {
    const record = packed(each('u16', [3, 1, 0x409, id, texts[index].length, at]));
    at += texts[index].length;
    return record;
  });
  return Buffer.concat([
    packed(each('u16', [0, NAMES.length, 6 + NAMES.length * 12])),
    ...records,
    ...texts,
  ]);
}

const WOFF2_TAG_INDEX: Record<string, number> = {
  cmap: 0,
  head: 1,
  hhea: 2,
  hmtx: 3,
  maxp: 4,
  name: 5,
  'OS/2': 6,
  post: 7,
  glyf: 10,
  loca: 11,
};
const STORED_AS_IN_A_FONT_FILE = 3 << 6;

function base128(value: number): Buffer {
  const groups = [value & 0x7f];
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) groups.unshift((rest & 0x7f) | 0x80);
  return Buffer.from(groups);
}

function paddedLength(length: number): number {
  return (length + 3) & ~3;
}

export function headingSpaceTables(): [string, Buffer][] {
  const notdef = notdefOutline();
  return [
    ['OS/2', os2()],
    ['cmap', cmap()],
    ['glyf', notdef],
    ['head', head()],
    ['hhea', hhea()],
    ['hmtx', hmtx()],
    ['loca', packed(each('u16', [0, notdef.length / 2, notdef.length / 2]))],
    ['maxp', maxp()],
    ['name', name()],
    ['post', post()],
  ];
}

export function headingSpaceFont(): Buffer {
  const tables = headingSpaceTables();
  const directory = Buffer.concat(
    tables.map(([tag, bytes]) => {
      const stored = tag === 'glyf' || tag === 'loca' ? STORED_AS_IN_A_FONT_FILE : 0;
      return Buffer.concat([Buffer.from([WOFF2_TAG_INDEX[tag] | stored]), base128(bytes.length)]);
    }),
  );
  const compressed = brotliCompressSync(Buffer.concat(tables.map(([, bytes]) => bytes)), {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
    },
  });
  const length = paddedLength(48 + directory.length + compressed.length);
  const asAFontFile =
    12 +
    16 * tables.length +
    tables.reduce((sum, [, bytes]) => sum + paddedLength(bytes.length), 0);
  const header = packed([
    ...each('u8', [...Buffer.from('wOF2', 'latin1')]),
    ['u32', 0x00010000],
    ['u32', length],
    ['u16', tables.length],
    ['u16', 0],
    ['u32', asAFontFile],
    ['u32', compressed.length],
    ...each('u16', [1, 0]),
    ...each('u32', [0, 0, 0, 0, 0]),
  ]);
  const file = Buffer.alloc(length);
  Buffer.concat([header, directory, compressed]).copy(file);
  return file;
}

if (import.meta.main) {
  writeFileSync(
    fileURLToPath(new URL('../public/fonts/HeadingSpace.woff2', import.meta.url)),
    headingSpaceFont(),
  );
}
