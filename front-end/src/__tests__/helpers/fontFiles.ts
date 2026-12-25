import { brotliDecompressSync } from 'node:zlib';

const WOFF2_KNOWN_TAGS = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
  'SVG ',
  'sbix',
  'acnt',
  'avar',
  'bdat',
  'bloc',
  'bsln',
  'cvar',
  'fdsc',
  'feat',
  'fmtx',
  'fvar',
  'gvar',
  'hsty',
  'just',
  'lcar',
  'mort',
  'morx',
  'opbd',
  'prop',
  'trak',
  'Zapf',
  'Silf',
  'Glat',
  'Gloc',
  'Feat',
  'Sill',
];

const WOFF2_HEADER_BYTES = 48;
const ARBITRARY_TAG = 0x3f;
const UNTRANSFORMED_GLYF_OR_LOCA = 3;

export type FontTables = Record<string, Buffer>;

function variableLengthNumber(bytes: Buffer, at: { offset: number }): number {
  let value = 0;
  for (let read = 0; read < 5; read += 1) {
    const byte = bytes[at.offset];
    at.offset += 1;
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new Error('a WOFF2 table length runs past five bytes');
}

export function tablesOfWoff2(bytes: Buffer): FontTables {
  if (bytes.toString('latin1', 0, 4) !== 'wOF2') throw new Error('the file is not WOFF2');
  const tableCount = bytes.readUInt16BE(12);
  const compressedBytes = bytes.readUInt32BE(20);
  const at = { offset: WOFF2_HEADER_BYTES };
  const entries: { tag: string; length: number }[] = [];
  for (let table = 0; table < tableCount; table += 1) {
    const flags = bytes[at.offset];
    at.offset += 1;
    let tag = WOFF2_KNOWN_TAGS[flags & ARBITRARY_TAG];
    if ((flags & ARBITRARY_TAG) === ARBITRARY_TAG) {
      tag = bytes.toString('latin1', at.offset, at.offset + 4);
      at.offset += 4;
    }
    const transform = flags >> 6;
    const originalLength = variableLengthNumber(bytes, at);
    const transformed =
      tag === 'glyf' || tag === 'loca' ? transform !== UNTRANSFORMED_GLYF_OR_LOCA : transform !== 0;
    entries.push({ tag, length: transformed ? variableLengthNumber(bytes, at) : originalLength });
  }
  const data = brotliDecompressSync(bytes.subarray(at.offset, at.offset + compressedBytes));
  const tables: FontTables = {};
  let offset = 0;
  for (const entry of entries) {
    tables[entry.tag] = data.subarray(offset, offset + entry.length);
    offset += entry.length;
  }
  return tables;
}

function isUnicode(platform: number, encoding: number): boolean {
  return platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
}

function segmentedGlyphs(cmap: Buffer, subtable: number, glyphs: Map<number, number>): void {
  const segments = cmap.readUInt16BE(subtable + 6) / 2;
  const ends = subtable + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  for (let segment = 0; segment < segments; segment += 1) {
    const end = cmap.readUInt16BE(ends + segment * 2);
    const start = cmap.readUInt16BE(starts + segment * 2);
    const delta = cmap.readUInt16BE(deltas + segment * 2);
    const rangeOffset = cmap.readUInt16BE(rangeOffsets + segment * 2);
    for (let code = start; code <= end && code !== 0xffff; code += 1) {
      let glyph = (code + delta) & 0xffff;
      if (rangeOffset !== 0) {
        const held = cmap.readUInt16BE(
          rangeOffsets + segment * 2 + rangeOffset + (code - start) * 2,
        );
        glyph = held === 0 ? 0 : (held + delta) & 0xffff;
      }
      if (glyph !== 0) glyphs.set(code, glyph);
    }
  }
}

export function glyphsByCodePoint(tables: FontTables): Map<number, number> {
  const cmap = tables.cmap;
  const glyphs = new Map<number, number>();
  const subtables = cmap.readUInt16BE(2);
  for (let record = 0; record < subtables; record += 1) {
    const platform = cmap.readUInt16BE(4 + record * 8);
    const encoding = cmap.readUInt16BE(6 + record * 8);
    if (!isUnicode(platform, encoding)) continue;
    const subtable = cmap.readUInt32BE(8 + record * 8);
    const format = cmap.readUInt16BE(subtable);
    if (format !== 4) {
      throw new Error(`a Unicode cmap subtable of format ${format} is not read here`);
    }
    segmentedGlyphs(cmap, subtable, glyphs);
  }
  return glyphs;
}

export function mappedCodePoints(tables: FontTables): Set<number> {
  return new Set(glyphsByCodePoint(tables).keys());
}

export function glyphCount(tables: FontTables): number {
  return tables.maxp.readUInt16BE(4);
}

export function advanceUnits(tables: FontTables, glyph: number): number {
  const measured = tables.hhea.readUInt16BE(34);
  return tables.hmtx.readUInt16BE(Math.min(glyph, measured - 1) * 4);
}

export function outlineBytes(tables: FontTables, glyph: number): number {
  const long = tables.head.readInt16BE(50) === 1;
  const offset = (index: number): number =>
    long ? tables.loca.readUInt32BE(index * 4) : tables.loca.readUInt16BE(index * 2) * 2;
  return offset(glyph + 1) - offset(glyph);
}

export function namesOf(tables: FontTables): string[] {
  const name = tables.name;
  const strings = name.readUInt16BE(4);
  return Array.from({ length: name.readUInt16BE(2) }, (_, record) => {
    const at = 6 + record * 12;
    const bytes = name.subarray(
      strings + name.readUInt16BE(at + 10),
      strings + name.readUInt16BE(at + 10) + name.readUInt16BE(at + 8),
    );
    return new TextDecoder('utf-16be').decode(bytes);
  });
}

export interface FaceMetrics {
  unitsPerEm: number;
  headFlags: number;
  ascender: number;
  descender: number;
  lineGap: number;
  typoAscender: number;
  typoDescender: number;
  typoLineGap: number;
  winAscent: number;
  winDescent: number;
  selection: number;
  xHeight: number;
  capHeight: number;
  strikeoutSize: number;
  strikeoutPosition: number;
  underlinePosition: number;
  underlineThickness: number;
}

export function faceMetrics(tables: FontTables): FaceMetrics {
  const os2 = tables['OS/2'];
  return {
    unitsPerEm: tables.head.readUInt16BE(18),
    headFlags: tables.head.readUInt16BE(16),
    ascender: tables.hhea.readInt16BE(4),
    descender: tables.hhea.readInt16BE(6),
    lineGap: tables.hhea.readInt16BE(8),
    typoAscender: os2.readInt16BE(68),
    typoDescender: os2.readInt16BE(70),
    typoLineGap: os2.readInt16BE(72),
    winAscent: os2.readUInt16BE(74),
    winDescent: os2.readUInt16BE(76),
    selection: os2.readUInt16BE(62),
    xHeight: os2.readInt16BE(86),
    capHeight: os2.readInt16BE(88),
    strikeoutSize: os2.readInt16BE(26),
    strikeoutPosition: os2.readInt16BE(28),
    underlinePosition: tables.post.readInt16BE(8),
    underlineThickness: tables.post.readInt16BE(10),
  };
}

export interface FontFaceRule {
  family: string;
  url: string;
  weight: string;
  unicodeRange?: string;
}

function descriptor(block: string, name: string): string | undefined {
  return block.match(new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;]+);`))?.[1].trim();
}

export function fontFaceRules(css: string): FontFaceRule[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...withoutComments.matchAll(/@font-face\s*\{([^{}]*)\}/g)].map(([, block]) => {
    const family = descriptor(block, 'font-family')?.replace(/^['"]|['"]$/g, '');
    const url = descriptor(block, 'src')?.match(/url\(['"]?([^'")]+)['"]?\)/)?.[1];
    if (!family || !url) throw new Error(`a @font-face rule names no family or file: ${block}`);
    const rule: FontFaceRule = { family, url, weight: descriptor(block, 'font-weight') ?? '400' };
    const unicodeRange = descriptor(block, 'unicode-range');
    if (unicodeRange !== undefined) rule.unicodeRange = unicodeRange;
    return rule;
  });
}

export function rangeAdmits(unicodeRange: string | undefined, codePoint: number): boolean {
  if (unicodeRange === undefined) return true;
  return unicodeRange.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    const low = parseInt(from, 16);
    const high = parseInt(to, 16);
    return codePoint >= low && codePoint <= high;
  });
}
