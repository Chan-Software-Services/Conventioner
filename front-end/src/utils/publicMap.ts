import { tableCode } from '@/components/layout/layoutDrawing';
import {
  publicSeatKey,
  type PublicMapAnswer,
  type PublicMapSeat,
} from '@/components/daymap/dayMap';
import type { SeatHalf } from '@/components/layout/layoutDrawing';
import { api } from '@/utils/api';
import { APPLICANT_READ_TIMEOUT_MS } from '@/utils/applicantApi';

export interface PublicMapRead {
  map: PublicMapAnswer | null;
  notFound: boolean;
  failed: boolean;
}

const mapPath = (slug: string) => `/public/markets/${encodeURIComponent(slug)}/map`;

export async function fetchPublicMap(slug: string): Promise<PublicMapRead> {
  try {
    const { data } = await api.get(mapPath(slug), { timeout: APPLICANT_READ_TIMEOUT_MS });
    return { map: data as PublicMapAnswer, notFound: false, failed: false };
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    return { map: null, notFound: status === 404, failed: status !== 404 };
  }
}

export async function fetchPublicMapImage(slug: string, locationId: string): Promise<Blob> {
  const { data } = await api.get(`${mapPath(slug)}/image/${encodeURIComponent(locationId)}`, {
    responseType: 'blob',
    timeout: APPLICANT_READ_TIMEOUT_MS,
  });
  return data as Blob;
}

export const DETAILS_NOT_LISTED = 'A vendor is at this table. Their details are not listed.';
export const NO_VENDORS_LISTED = 'No vendors are listed for this day yet.';
export const MAP_COULD_NOT_LOAD = 'The map could not be loaded.';

export const freeTableOn = (day: string) => `This table is free on ${day}.`;
export const freeHalfOn = (day: string) => `This half is free on ${day}.`;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function calendarDay(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : null;
}

export function dayInWords(date: string): string {
  const day = calendarDay(date);
  if (!day) return date;
  return `${WEEKDAYS[day.getUTCDay()]} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

export function shortDay(date: string): string {
  const day = calendarDay(date);
  return day ? `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}` : date;
}

export function openingDate(dates: readonly string[], asked: unknown, today: string): string {
  if (typeof asked === 'string' && dates.includes(asked)) return asked;
  return dates.find((date) => date >= today) ?? dates[dates.length - 1] ?? '';
}

export type PickedHalf = 'left' | 'right';

export interface MapPlace {
  date: string;
  locationId: string;
  tableId: string | null;
  half: PickedHalf | null;
}

const asString = (value: unknown) => (typeof value === 'string' ? value : undefined);

export function mapPlace(
  map: Pick<PublicMapAnswer, 'dates' | 'locations'>,
  query: Record<string, unknown>,
  today: string,
): MapPlace {
  const askedLocation = asString(query.location);
  const askedTable = asString(query.table);
  const holds = (locationId: string, tableId: string | undefined) =>
    Boolean(tableId) &&
    Boolean(
      map.locations
        .find((location) => location.id === locationId)
        ?.layout.tables.some((table) => table.id === tableId),
    );
  const listed = map.locations.find((location) => location.id === askedLocation);
  const ofTable = map.locations.find((location) => holds(location.id, askedTable));
  const locationId = (listed ?? ofTable ?? map.locations[0])?.id ?? '';
  const tableId = askedTable && holds(locationId, askedTable) ? askedTable : null;
  const askedHalf = asString(query.half);
  return {
    date: openingDate(map.dates, query.date, today),
    locationId,
    tableId,
    half: tableId && (askedHalf === 'left' || askedHalf === 'right') ? askedHalf : null,
  };
}

export interface CardLink {
  href: string;
  text: string;
}

export function websiteLink(address: string | null): CardLink | null {
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.host) return null;
  return { href: url.href, text: url.host };
}

const HANDLE = /^[A-Za-z0-9._]{1,30}$/;

export function instagramLink(handle: string | null): CardLink | null {
  if (!handle || !HANDLE.test(handle)) return null;
  return { href: `https://www.instagram.com/${handle}/`, text: `@${handle}` };
}

interface MapTable {
  tableId: string;
  code: string;
  locationId: string;
  locationName: string;
}

function mapTables(map: Pick<PublicMapAnswer, 'locations'>): Map<string, MapTable> {
  const tables = new Map<string, MapTable>();
  for (const location of map.locations) {
    const sections = new Map(location.sections.map((section) => [section.id, section]));
    for (const table of location.layout.tables) {
      const code = tableCode(table, sections.get(table.sectionId));
      if (!code || tables.has(table.id)) continue;
      tables.set(table.id, {
        tableId: table.id,
        code,
        locationId: location.id,
        locationName: location.name,
      });
    }
  }
  return tables;
}

export interface ListedVendor {
  key: string;
  name: string;
  tableId: string;
  code: string;
  locationId: string;
  locationName: string;
}

export function mapListing(
  map: Pick<PublicMapAnswer, 'locations' | 'seats'>,
  date: string,
): ListedVendor[] {
  const tables = mapTables(map);
  const listed: ListedVendor[] = [];
  for (const seat of map.seats) {
    const table = tables.get(seat.tableId);
    if (seat.date !== date || !seat.name || !table) continue;
    listed.push({ key: publicSeatKey(seat), name: seat.name, ...table });
  }
  return listed.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

export interface CardPart {
  side: SeatHalf;
  seat: PublicMapSeat | null;
}

export interface TableCard {
  code: string;
  halves: CardPart[];
}

export function tableCard(
  map: Pick<PublicMapAnswer, 'locations' | 'seats'>,
  date: string,
  tableId: string,
): TableCard | null {
  const table = mapTables(map).get(tableId);
  if (!table) return null;
  const at = map.seats.filter((seat) => seat.date === date && seat.tableId === tableId);
  const part = (side: SeatHalf) => at.find((seat) => seat.half === side) ?? null;
  const whole = part('whole');
  const split = !whole && at.length > 0;
  return {
    code: table.code,
    halves: split
      ? [
          { side: 'left', seat: part('left') },
          { side: 'right', seat: part('right') },
        ]
      : [{ side: 'whole', seat: whole }],
  };
}

export function shownParts(card: TableCard, half: PickedHalf | null): TableCard {
  const part = half ? card.halves.find((h) => h.side === half) : undefined;
  return part ? { ...card, halves: [part] } : card;
}
