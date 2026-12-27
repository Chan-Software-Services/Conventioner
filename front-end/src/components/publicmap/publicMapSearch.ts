import { publicSeatKey, type PublicMapAnswer } from '@/components/daymap/dayMap';
import { instagramLink, mapListing, websiteLink } from '@/utils/publicMap';

export interface PublicVendorEntry {
  key: string;
  name: string;
  tableId: string;
  code: string;
  locationId: string;
  locationName: string;
  sectionName: string | null;
  website: string | null;
  instagram: string | null;
}

export function publicVendorEntries(
  map: Pick<PublicMapAnswer, 'locations' | 'seats'>,
  date: string,
): PublicVendorEntry[] {
  const seats = new Map(
    map.seats.filter((seat) => seat.date === date).map((seat) => [publicSeatKey(seat), seat]),
  );
  const sections = new Map<string, string>();
  for (const location of map.locations) {
    const names = new Map(location.sections.map((section) => [section.id, section.name]));
    for (const table of location.layout.tables) {
      const name = names.get(table.sectionId);
      if (name !== undefined && !sections.has(table.id)) sections.set(table.id, name);
    }
  }
  return mapListing(map, date).map((vendor) => {
    const seat = seats.get(vendor.key);
    const instagram = instagramLink(seat?.instagram ?? null) ? seat!.instagram : null;
    return {
      key: vendor.key,
      name: vendor.name,
      tableId: vendor.tableId,
      code: vendor.code,
      locationId: vendor.locationId,
      locationName: vendor.locationName,
      sectionName: sections.get(vendor.tableId) ?? null,
      website: websiteLink(seat?.website ?? null)?.text ?? null,
      instagram,
    };
  });
}

const plain = (words: string) => words.trim().toLowerCase().replace(/\s+/g, ' ');
const spaceless = (words: string) => words.replace(/\s/g, '');

export function findsVendor(entry: PublicVendorEntry, words: string): boolean {
  const asked = plain(words);
  if (!asked) return true;
  const inside = (field: string | null, what = asked) =>
    Boolean(field) && Boolean(what) && plain(field!).includes(what);
  return (
    inside(entry.name) ||
    inside(entry.website) ||
    inside(entry.instagram, asked.replace(/^@/, '')) ||
    inside(entry.code) ||
    inside(spaceless(entry.code), spaceless(asked)) ||
    inside(entry.sectionName)
  );
}
