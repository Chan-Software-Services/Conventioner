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

function segmentedCodePoints(cmap: Buffer, subtable: number, mapped: Set<number>): void {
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
      if (glyph !== 0) mapped.add(code);
    }
  }
}

function groupedCodePoints(cmap: Buffer, subtable: number, mapped: Set<number>): void {
  const groups = cmap.readUInt32BE(subtable + 12);
  for (let group = 0; group < groups; group += 1) {
    const start = cmap.readUInt32BE(subtable + 16 + group * 12);
    const end = cmap.readUInt32BE(subtable + 20 + group * 12);
    const firstGlyph = cmap.readUInt32BE(subtable + 24 + group * 12);
    for (let code = start; code <= end; code += 1) {
      if (firstGlyph + code - start !== 0) mapped.add(code);
    }
  }
}

export function mappedCodePoints(tables: FontTables): Set<number> {
  const cmap = tables.cmap;
  const mapped = new Set<number>();
  const subtables = cmap.readUInt16BE(2);
  for (let record = 0; record < subtables; record += 1) {
    const platform = cmap.readUInt16BE(4 + record * 8);
    const encoding = cmap.readUInt16BE(6 + record * 8);
    if (!isUnicode(platform, encoding)) continue;
    const subtable = cmap.readUInt32BE(8 + record * 8);
    const format = cmap.readUInt16BE(subtable);
    if (format === 4) segmentedCodePoints(cmap, subtable, mapped);
    else if (format === 12) groupedCodePoints(cmap, subtable, mapped);
    else throw new Error(`a Unicode cmap subtable of format ${format} is not read here`);
  }
  return mapped;
}

export interface LineMetrics {
  ascentEm: number;
  descentEm: number;
  lineGapEm: number;
}

export function lineMetrics(tables: FontTables): LineMetrics {
  const unitsPerEm = tables.head.readUInt16BE(18);
  return {
    ascentEm: tables.hhea.readInt16BE(4) / unitsPerEm,
    descentEm: -tables.hhea.readInt16BE(6) / unitsPerEm,
    lineGapEm: tables.hhea.readInt16BE(8) / unitsPerEm,
  };
}

export interface FontFaceRule {
  family: string;
  url: string;
  weight: string;
  unicodeRange?: string;
  sizeAdjust?: string;
  ascentOverride?: string;
  descentOverride?: string;
  lineGapOverride?: string;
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
    const optional = {
      unicodeRange: descriptor(block, 'unicode-range'),
      sizeAdjust: descriptor(block, 'size-adjust'),
      ascentOverride: descriptor(block, 'ascent-override'),
      descentOverride: descriptor(block, 'descent-override'),
      lineGapOverride: descriptor(block, 'line-gap-override'),
    };
    for (const [key, value] of Object.entries(optional)) {
      if (value !== undefined) rule[key as keyof typeof optional] = value;
    }
    return rule;
  });
}

export function rangeAdmits(unicodeRange: string | undefined, codePoint: number): boolean {
  if (unicodeRange === undefined) return true;
  return unicodeRange.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    const low = parseInt(from.replace(/\?/g, '0'), 16);
    const high = parseInt(to.replace(/\?/g, 'F'), 16);
    return codePoint >= low && codePoint <= high;
  });
}

export function percent(value: string | undefined): number {
  const read = value?.match(/^(\d+(?:\.\d+)?)%$/)?.[1];
  if (read === undefined) throw new Error(`"${value}" is not a percentage`);
  return Number(read) / 100;
}
