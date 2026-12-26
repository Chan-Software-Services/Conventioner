import type {
  FloorplanObject,
  FloorplanTable,
  FloorplanZone,
  SectionObject,
  TableTypeObject,
} from '@/assets/types/datatypes';
import type { DayMapLocation } from '@/components/daymap/dayMap';
import type { MapSeat, SeatHalf, SeatTone } from '@/components/layout/layoutDrawing';

export interface FixtureHall {
  layout: FloorplanObject;
  locationName: string;
  sections: SectionObject[];
  tableTypes: TableTypeObject[];
  imageUrl: string;
}

const SIX_FOOT: TableTypeObject = {
  id: 'type-6ft',
  name: 'Standard 6 ft',
  widthMm: 1830,
  depthMm: 760,
};
const SQUARE: TableTypeObject = {
  id: 'type-4ft',
  name: 'Square 4 ft',
  widthMm: 1220,
  depthMm: 1220,
};

export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function row(
  sectionId: string,
  from: [number, number],
  count: number,
  options: { down?: boolean; first?: number; stepMm?: number; type?: TableTypeObject } = {},
): FloorplanTable[] {
  const { down = false, first = 1, stepMm = 1980, type = SIX_FOOT } = options;
  return Array.from({ length: count }, (_, i) => ({
    id: `${sectionId}-${first + i}`,
    sectionId,
    number: first + i,
    tableTypeId: type.id,
    xMm: down ? from[0] : from[0] + i * stepMm,
    yMm: down ? from[1] + i * stepMm : from[1],
    rotation: down ? 90 : 0,
  }));
}

function planImage(widthMm: number, heightMm: number, rooms: [string, number[]][]): string {
  const w = widthMm / 30;
  const h = heightMm / 30;
  const ink = '#6d6a66';
  const named = rooms
    .map(
      ([name, [x, y, width, height]]) =>
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="none" stroke="${ink}" stroke-width="3"/>` +
        `<text x="${x + width / 2}" y="${y + height / 2 + 6}" font-size="16" text-anchor="middle" fill="${ink}" font-family="sans-serif">${name}</text>`,
    )
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="#fbfaf7"/>` +
    `<rect x="16" y="16" width="${w - 32}" height="${h - 32}" fill="none" stroke="${ink}" stroke-width="10"/>` +
    `<rect x="${w / 2 - 60}" y="${h - 26}" width="120" height="20" fill="#fbfaf7"/>` +
    `<path d="M${w / 2 - 60} ${h - 16} A60 60 0 0 1 ${w / 2} ${h - 76}" fill="none" stroke="${ink}" stroke-width="2"/>` +
    `<path d="M${w / 2 + 60} ${h - 16} A60 60 0 0 0 ${w / 2} ${h - 76}" fill="none" stroke="${ink}" stroke-width="2"/>` +
    named +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function hall(
  id: string,
  widthMm: number,
  heightMm: number,
  tables: FloorplanTable[],
  zones: FloorplanZone[],
  locationId = 'loc-upper',
): FloorplanObject {
  return {
    id,
    locationId,
    revision: 1,
    imageGridfsId: `${id}-image`,
    imageWidth: widthMm / 30,
    imageHeight: heightMm / 30,
    scalePxPerUnit: 1 / 30,
    tables,
    zones,
    sectionStyles: [],
    startingCounts: [],
  };
}

const UPPER = { id: 'loc-upper', name: 'Upper Hall' };
const LOWER = { id: 'loc-lower', name: 'Lower Hall' };
const section = (
  id: string,
  name: string,
  tier: SectionObject['tier'] = null,
  location = UPPER,
): SectionObject => ({
  id,
  name,
  location,
  tier,
  count: 0,
});

export function upperHall(): FixtureHall {
  const tables = [
    ...row('sec-gold', [2480, 6615], 9, { down: true }),
    ...row('sec-gold', [6800, 2480], 4, { first: 10 }),
    ...row('sec-silver', [10_815, 10_280], 9),
    ...row('sec-silver', [10_815, 11_090], 9, { first: 10 }),
    ...row('sec-bronze', [8415, 21_080], 11),
    ...row('sec-food', [34_280, 7815], 7, { down: true }),
  ];
  const zones: FloorplanZone[] = [
    { id: 'zone-stage', label: 'Stage', xMm: 14_100, yMm: 1080, widthMm: 9000, depthMm: 3600 },
    { id: 'zone-pillar-1', label: '', xMm: 11_700, yMm: 15_600, widthMm: 720, depthMm: 720 },
    { id: 'zone-pillar-2', label: '', xMm: 24_000, yMm: 15_600, widthMm: 720, depthMm: 720 },
  ];
  return {
    layout: hall('fp-upper', 36_000, 24_000, tables, zones),
    locationName: UPPER.name,
    sections: [
      section('sec-gold', 'Gold row', { id: 1, name: 'Gold' }),
      section('sec-silver', 'Silver aisle', { id: 2, name: 'Silver' }),
      section('sec-bronze', 'Bronze row', { id: 3, name: 'Bronze' }),
      section('sec-food', 'Food court'),
    ],
    tableTypes: [SIX_FOOT, SQUARE],
    imageUrl: planImage(36_000, 24_000, [
      ['Kitchen', [16, 16, 160, 110]],
      ['Toilets', [1024, 700, 160, 84]],
    ]),
  };
}

export function nineSections(): FixtureHall {
  const sections = Array.from({ length: 9 }, (_, i) => section(`sec-${i + 1}`, `Row ${i + 1}`));
  const tables = sections.flatMap((s, i) => row(s.id!, [3000, 2500 + i * 2200], 6));
  const loose: FloorplanTable[] = [0, 1].map((i) => ({
    id: `loose-${i + 1}`,
    sectionId: null,
    number: null,
    tableTypeId: SQUARE.id,
    xMm: 24_000 + i * 2600,
    yMm: 12_000,
    rotation: i * 45,
  }));
  const layout = hall('fp-nine', 36_000, 24_000, [...tables, ...loose], []);
  layout.sectionStyles = [{ sectionId: 'sec-3', color: 3, labelAt: { xMm: 31_000, yMm: 6900 } }];
  return {
    layout,
    locationName: 'Lower Hall',
    sections,
    tableTypes: [SIX_FOOT, SQUARE],
    imageUrl: planImage(36_000, 24_000, []),
  };
}

export function bigHall(seed: number, count = 400): FixtureHall {
  const draw = seeded(seed);
  const sections = Array.from({ length: 8 }, (_, i) => section(`sec-${i + 1}`, `Block ${i + 1}`));
  const perSection = Math.ceil(count / sections.length);
  const numbers = new Map<string, number>();
  const tables: FloorplanTable[] = [];
  for (let r = 0; tables.length < count; r++) {
    const startMm = 3000 + Math.round(draw() * 1500);
    for (let c = 0; c < 25 && tables.length < count; c++) {
      const s = sections[Math.floor(tables.length / perSection)];
      const number = (numbers.get(s.id!) ?? 0) + 1;
      numbers.set(s.id!, number);
      tables.push({
        id: `big-${tables.length + 1}`,
        sectionId: s.id!,
        number,
        tableTypeId: SIX_FOOT.id,
        xMm: startMm + c * 2100,
        yMm: 3000 + r * 2200,
        rotation: draw() < 0.1 ? Math.round(draw() * 20 - 10) : 0,
      });
    }
  }
  return {
    layout: hall('fp-big', 60_000, 40_000, tables, []),
    locationName: 'Great Hall',
    sections,
    tableTypes: [SIX_FOOT],
    imageUrl: planImage(60_000, 40_000, []),
  };
}

export function lowerHall(): FixtureHall {
  const tables = [
    ...row('sec-craft', [3000, 2500], 8, { stepMm: 2300 }),
    ...row('sec-food-lane', [21_500, 5000], 6, { down: true, stepMm: 1900 }),
  ];
  const zones: FloorplanZone[] = [
    {
      id: 'zone-lower-stage',
      label: 'Stage',
      xMm: 7000,
      yMm: 8000,
      widthMm: 6000,
      depthMm: 3000,
      rotation: 30,
    },
  ];
  return {
    layout: hall('fp-lower', 24_000, 16_000, tables, zones, LOWER.id),
    locationName: LOWER.name,
    sections: [
      section('sec-craft', 'Craft lane', null, LOWER),
      section('sec-food-lane', 'Food lane', null, LOWER),
    ],
    tableTypes: [SIX_FOOT, SQUARE],
    imageUrl: planImage(24_000, 16_000, [['Lift', [660, 400, 100, 90]]]),
  };
}

const NAME_FIRST = [
  'Amber',
  'Birch',
  'Cobalt',
  'Driftwood',
  'Ember',
  'Fennel',
  'Granite',
  'Harbour',
  'Indigo',
  'Juniper',
  'Kelp',
  'Linden',
  'Marigold',
  'Nettle',
  'Oakmoss',
  'Pebble',
  'Quill',
  'Rowan',
];
const NAME_KIND = [
  'Ceramics',
  'Candles',
  'Prints',
  'Knits',
  'Soaps',
  'Jams',
  'Leather',
  'Glass',
  'Tea',
  'Woodwork',
  'Zines',
  'Bakery',
];

export interface FixtureDay {
  locations: DayMapLocation[];
  tableTypes: TableTypeObject[];
  seats: MapSeat[];
  counts: {
    tables: number;
    free: number;
    shared: number;
    halfFree: number;
    filled: number;
    checkedOut: number;
    outlined: number;
  };
}

export function marketDay(seed: number): FixtureDay {
  const draw = seeded(seed);
  const halls = [upperHall(), lowerHall()];
  const seats: MapSeat[] = [];
  const counts = {
    tables: 0,
    free: 0,
    shared: 0,
    halfFree: 0,
    filled: 0,
    checkedOut: 0,
    outlined: 0,
  };
  const seat = (tableId: string, half: SeatHalf) => {
    const at = draw();
    const tone: SeatTone = at < 1 / 2 ? 'filled' : at < 2 / 3 ? 'checkedOut' : 'outlined';
    counts[tone] += 1;
    const n = seats.length + 1;
    seats.push({
      key: `vendor-${n}`,
      tableId,
      half,
      tone,
      name: `${NAME_FIRST[Math.floor(draw() * NAME_FIRST.length)]} ${NAME_KIND[Math.floor(draw() * NAME_KIND.length)]}`,
    });
  };
  for (const { layout } of halls) {
    for (const table of layout.tables) {
      counts.tables += 1;
      const r = draw();
      if (r < 1 / 8) {
        counts.free += 1;
      } else if (r < 1 / 8 + 1 / 6) {
        counts.shared += 1;
        const free = draw();
        if (free < 1 / 6) counts.halfFree += 1;
        else seat(table.id, 'left');
        if (free >= 1 / 6 && free < 1 / 3) counts.halfFree += 1;
        else seat(table.id, 'right');
      } else {
        seat(table.id, 'whole');
      }
    }
  }
  return {
    locations: halls.map((fixture) => ({
      id: fixture.layout.locationId!,
      name: fixture.locationName,
      layout: fixture.layout,
      sections: fixture.sections,
      imageUrl: fixture.imageUrl,
    })),
    tableTypes: [SIX_FOOT, SQUARE],
    seats,
    counts,
  };
}
