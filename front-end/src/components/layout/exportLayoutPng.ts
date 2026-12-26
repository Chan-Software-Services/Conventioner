import { createApp, nextTick } from 'vue';
import type {
  FloorplanObject,
  LocationObject,
  SectionObject,
  TableTypeObject,
} from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { canvasColor } from '@/utils/canvasColor';
import { saveFile } from '@/utils/download';
import { marketNameToKebabSlug } from '@/utils/marketSlug';
import { getDatesInWords } from '@/utils/utils';
import LayoutMap from './LayoutMap.vue';
import { NO_SECTION_PAINT, layoutSections, textWidthPx, type Paint } from './layoutDrawing';
import { hallOf } from './layoutGeometry';

const PAGE_WIDTH_PX = 1600;
const PNG_SCALE = 2;
const MARGIN_PX = 56;
const MAP_WIDTH_PX = PAGE_WIDTH_PX - MARGIN_PX * 2;
const MAX_MAP_HEIGHT_PX = 8000;

const NAME_SIZE_PX = 44;
const MIN_NAME_SIZE_PX = 28;
const PLACE_SIZE_PX = 22;
const DATES_SIZE_PX = 18;
const HEAD_HEIGHT_PX = 64;
const GAP_PX = 32;

const LEGEND_TEXT_PX = 18;
const LEGEND_TIER_PX = 16;
const LEGEND_ROW_PX = 36;
const SWATCH_WIDTH_PX = 32;
const SWATCH_HEIGHT_PX = 20;
const ITEM_GAP_PX = 40;

interface FaceDescriptors {
  family: string;
  weight: string;
  unicodeRange?: string;
}

export const FONTS: readonly (FaceDescriptors & { url: string })[] = [
  { family: 'Outfit', url: '/fonts/Outfit-VariableFont_wght.woff2', weight: '100 900' },
  {
    family: 'Merge One',
    url: '/fonts/HeadingSpace.woff2',
    weight: '400',
    unicodeRange: 'U+0020, U+00A0',
  },
  { family: 'Merge One', url: '/fonts/MergeOne-Regular.woff2', weight: '400' },
];

export interface LayoutExport {
  market: { name: string; slug?: string; dates: readonly string[] };
  location: Pick<LocationObject, 'name'>;
  layout: FloorplanObject;
  sections: readonly SectionObject[];
  tableTypes: readonly TableTypeObject[];
  withImage: boolean;
  withNumbers: boolean;
}

export function layoutPngName(
  market: { name: string; slug?: string },
  location: Pick<LocationObject, 'name'>,
): string {
  const parts = [
    market.slug || marketNameToKebabSlug(market.name),
    marketNameToKebabSlug(location.name),
  ];
  return `${parts.filter(Boolean).join('-')}-layout.png`;
}

export async function exportLayoutPng(what: LayoutExport): Promise<void> {
  const png = await layoutPng(what);
  saveFile(png, layoutPngName(what.market, what.location));
}

async function layoutPng(what: LayoutExport): Promise<Blob> {
  const hall = hallOf(what.layout);
  if (!hall) throw new Error('A layout with no scale has no map to export');
  const [fonts, image] = await Promise.all([
    fontFaces(),
    what.withImage && what.layout.imageGridfsId ? imageDataUrl(what.layout.imageGridfsId) : '',
  ]);
  await Promise.all(
    [
      `400 ${NAME_SIZE_PX}px 'Merge One'`,
      `600 ${PLACE_SIZE_PX}px Outfit`,
      `400 ${DATES_SIZE_PX}px Outfit`,
    ].map((font) => document.fonts?.load(font)),
  );
  const mapSize = mapSizePx(hall);
  const map = await drawnMap(what, image, mapSize);
  const svg = layoutPngSvg({ ...what, map, mapSize, fonts });
  return render(svg.markup, svg.width, svg.height);
}

export function mapSizePx(hall: { widthMm: number; heightMm: number }): {
  width: number;
  height: number;
} {
  const height = (MAP_WIDTH_PX * hall.heightMm) / hall.widthMm;
  if (height <= MAX_MAP_HEIGHT_PX) return { width: MAP_WIDTH_PX, height: Math.round(height) };
  return {
    width: Math.round((MAX_MAP_HEIGHT_PX * hall.widthMm) / hall.heightMm),
    height: MAX_MAP_HEIGHT_PX,
  };
}

async function drawnMap(
  what: LayoutExport,
  imageUrl: string,
  size: { width: number; height: number },
): Promise<SVGSVGElement> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: `${size.width}px`,
    height: `${size.height}px`,
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  document.body.appendChild(host);
  const app = createApp(LayoutMap, {
    layout: what.layout,
    locationName: what.location.name,
    sections: what.sections,
    tableTypes: what.tableTypes,
    mode: 'print',
    imageUrl,
    showImage: what.withImage,
    numbers: what.withNumbers,
  });
  try {
    app.mount(host);
    await nextTick();
    await document.fonts?.ready;
    await nextTick();
    const drawn = host.querySelector('svg');
    if (!drawn) throw new Error('The layout drew no map');
    return standaloneMap(drawn, size);
  } finally {
    app.unmount();
    host.remove();
  }
}

export function standaloneMap(
  drawn: SVGSVGElement,
  size: { width: number; height: number },
): SVGSVGElement {
  const map = drawn.cloneNode(true) as SVGSVGElement;
  const [, , viewWidth, viewHeight] = (map.getAttribute('viewBox') ?? '0 0 1 1')
    .split(/\s+/)
    .map(Number);
  const mmPerPx = Math.max(viewWidth / size.width, viewHeight / size.height);
  for (const el of [map, ...map.querySelectorAll('*')]) {
    for (const name of ['class', 'style', 'tabindex', 'data-testid']) el.removeAttribute(name);
    for (const name of ['fill', 'stroke']) {
      const value = el.getAttribute(name);
      if (value) el.setAttribute(name, canvasColor(value));
    }
    if (el.getAttribute('vector-effect') === 'non-scaling-stroke') {
      el.removeAttribute('vector-effect');
      const width = Number(el.getAttribute('stroke-width') ?? 1);
      el.setAttribute('stroke-width', String(width * mmPerPx));
      const dashes = el.getAttribute('stroke-dasharray');
      if (dashes)
        el.setAttribute(
          'stroke-dasharray',
          dashes
            .split(/[\s,]+/)
            .map((dash) => String(Number(dash) * mmPerPx))
            .join(' '),
        );
    }
  }
  map.setAttribute('width', String(size.width));
  map.setAttribute('height', String(size.height));
  return map;
}

export interface EmbeddedFont extends FaceDescriptors {
  dataUrl: string;
}

interface LegendEntry {
  swatch: Paint | 'zone';
  name: string;
  tier: string;
}

export function legendEntries(
  layout: FloorplanObject,
  sections: readonly SectionObject[],
): LegendEntry[] {
  const drawn = layoutSections(layout, sections);
  const entries: LegendEntry[] = drawn
    .filter(({ tables }) => tables.length)
    .map(({ section, paint }) => ({
      swatch: { fill: paint.fill, edge: paint.edge },
      name: section.name,
      tier: section.tier?.name ?? '',
    }));
  const placed = drawn.reduce((sum, { tables }) => sum + tables.length, 0);
  if (placed < layout.tables.length)
    entries.push({ swatch: NO_SECTION_PAINT, name: 'In no section', tier: '' });
  if (layout.zones.length) entries.push({ swatch: 'zone', name: 'No tables', tier: '' });
  return entries;
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const color = (token: string) => escape(canvasColor(`var(${token})`));

function fitted(text: string, widthPx: number, sizePx: number, weight: number, family?: string) {
  if (textWidthPx(text, sizePx, weight, family) <= widthPx) return text;
  let kept = text;
  while (kept.length > 1 && textWidthPx(`${kept}…`, sizePx, weight, family) > widthPx)
    kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

export function layoutPngSvg(page: {
  market: { name: string; dates: readonly string[] };
  location: Pick<LocationObject, 'name'>;
  layout: FloorplanObject;
  sections: readonly SectionObject[];
  map: SVGSVGElement;
  mapSize: { width: number; height: number };
  fonts: readonly EmbeddedFont[];
}): { markup: string; width: number; height: number } {
  const black = color('--mm-black');
  const muted = color('--mm-text-muted');
  const right = PAGE_WIDTH_PX - MARGIN_PX;

  const place = page.location.name;
  const dates = getDatesInWords(page.market.dates);
  const placeWidth = Math.max(
    textWidthPx(place, PLACE_SIZE_PX, 600),
    dates ? textWidthPx(dates, DATES_SIZE_PX, 400) : 0,
  );
  const nameRoom = MAP_WIDTH_PX - placeWidth - GAP_PX;
  const fullName = textWidthPx(page.market.name, NAME_SIZE_PX, 400, 'Merge One');
  const nameSize = Math.max(
    MIN_NAME_SIZE_PX,
    Math.min(NAME_SIZE_PX, (NAME_SIZE_PX * nameRoom) / fullName),
  );
  const name = fitted(page.market.name, nameRoom, nameSize, 400, 'Merge One');
  const head = [
    `<text x="${MARGIN_PX}" y="${MARGIN_PX + 46}" font-family="'Merge One', serif" font-size="${nameSize}" fill="${black}">${escape(name)}</text>`,
    `<text x="${right}" y="${MARGIN_PX + 24}" font-family="Outfit, sans-serif" font-weight="600" font-size="${PLACE_SIZE_PX}" text-anchor="end" fill="${black}">${escape(place)}</text>`,
    dates
      ? `<text x="${right}" y="${MARGIN_PX + 54}" font-family="Outfit, sans-serif" font-weight="400" font-size="${DATES_SIZE_PX}" text-anchor="end" fill="${muted}">${escape(dates)}</text>`
      : '',
  ];

  const mapTop = MARGIN_PX + HEAD_HEIGHT_PX + GAP_PX;
  const mapLeft = (PAGE_WIDTH_PX - page.mapSize.width) / 2;
  page.map.setAttribute('x', String(mapLeft));
  page.map.setAttribute('y', String(mapTop));
  const mapMarkup = new XMLSerializer().serializeToString(page.map);
  const mapEdge = `<rect x="${mapLeft - 0.5}" y="${mapTop - 0.5}" width="${page.mapSize.width + 1}" height="${page.mapSize.height + 1}" fill="none" stroke="${color('--mm-border')}" stroke-width="1"/>`;

  const legend: string[] = [];
  let x = MARGIN_PX;
  let row = 0;
  const legendTop = mapTop + page.mapSize.height + GAP_PX;
  for (const entry of legendEntries(page.layout, page.sections)) {
    const nameWidth = textWidthPx(entry.name, LEGEND_TEXT_PX, 600);
    const tierWidth = entry.tier ? 8 + textWidthPx(entry.tier, LEGEND_TIER_PX, 400) : 0;
    const width = SWATCH_WIDTH_PX + 10 + nameWidth + tierWidth;
    if (x > MARGIN_PX && x + width > right) {
      x = MARGIN_PX;
      row += 1;
    }
    const middle = legendTop + row * LEGEND_ROW_PX + LEGEND_ROW_PX / 2;
    const swatch =
      entry.swatch === 'zone'
        ? `fill="url(#legend-hatch)" stroke="${color('--layout-zone-edge')}" stroke-dasharray="4 3"`
        : `fill="${color(entry.swatch.fill)}" stroke="${color(entry.swatch.edge)}"`;
    legend.push(
      `<rect x="${x}" y="${middle - SWATCH_HEIGHT_PX / 2}" width="${SWATCH_WIDTH_PX}" height="${SWATCH_HEIGHT_PX}" rx="6" ${swatch} stroke-width="1.5"/>`,
      `<text x="${x + SWATCH_WIDTH_PX + 10}" y="${middle}" dy="0.36em" font-family="Outfit, sans-serif" font-weight="600" font-size="${LEGEND_TEXT_PX}" fill="${black}">${escape(entry.name)}</text>`,
    );
    if (entry.tier)
      legend.push(
        `<text x="${x + SWATCH_WIDTH_PX + 10 + nameWidth + 8}" y="${middle}" dy="0.36em" font-family="Outfit, sans-serif" font-weight="400" font-size="${LEGEND_TIER_PX}" fill="${muted}">${escape(entry.tier)}</text>`,
      );
    x += width + ITEM_GAP_PX;
  }
  const legendHeight = legend.length ? (row + 1) * LEGEND_ROW_PX : 0;

  const width = PAGE_WIDTH_PX;
  const height = Math.ceil(
    legendTop + legendHeight + (legend.length ? MARGIN_PX : MARGIN_PX - GAP_PX),
  );
  const faces = page.fonts.map(fontFaceRule).join('\n');
  const markup = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * PNG_SCALE}" height="${height * PNG_SCALE}" viewBox="0 0 ${width} ${height}">`,
    `<defs><style>${faces}</style>`,
    `<pattern id="legend-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${color('--layout-zone-fill')}"/><line x1="0.75" y1="0" x2="0.75" y2="6" stroke="${color('--layout-zone-hatch')}" stroke-width="1.5"/></pattern>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="white"/>`,
    ...head,
    mapMarkup,
    mapEdge,
    ...legend,
    `</svg>`,
  ].join('\n');
  return { markup, width, height };
}

function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function fontFaces(): Promise<EmbeddedFont[]> {
  return Promise.all(
    FONTS.map(async ({ url, ...face }) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const blob = await response.blob();
      return { ...face, dataUrl: await dataUrlOf(new Blob([blob], { type: 'font/woff2' })) };
    }),
  );
}

function fontFaceRule(font: EmbeddedFont): string {
  const descriptors = [
    `font-family: '${font.family}'`,
    `src: url(${font.dataUrl}) format('woff2')`,
    `font-weight: ${font.weight}`,
    'font-style: normal',
    font.unicodeRange && `unicode-range: ${font.unicodeRange}`,
  ];
  return `@font-face { ${descriptors.filter(Boolean).join('; ')}; }`;
}

async function imageDataUrl(gridfsId: string): Promise<string> {
  const { data } = await api.get<Blob>(`/floorplans/${encodeURIComponent(gridfsId)}`, {
    responseType: 'blob',
  });
  return dataUrlOf(data);
}

async function render(markup: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The layout could not be drawn'));
    });
    image.src = url;
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = width * PNG_SCALE;
    canvas.height = height * PNG_SCALE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas to draw the layout on');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The PNG could not be made'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
