import type { ApplicationStatus, VerdictGiver } from '@/assets/types/datatypes';
import { statusLabel, verdictGiverLine } from '@/utils/verdicts';
import {
  rowStatus,
  sectionsInPlanOrder,
  sectionsOnTheGrid,
  type MarketTableRow,
} from '@/utils/resultFilters';

export const FULL_TABLE = 'Full Table';
export const HALF_TABLE_LEFT = 'Half Table (Left)';
export const HALF_TABLE_RIGHT = 'Half Table (Right)';

export type Seat = typeof FULL_TABLE | typeof HALF_TABLE_LEFT | typeof HALF_TABLE_RIGHT;

export interface PlaceableVendor {
  email: string;
  tableChoice: string;
  availableDates: string[];
  acceptedTiersByDate: Record<string, string[]>;
  maxDates: number | null;
  notApproved: NotApproved | null;
  inTheRun: boolean;
  addedByHand: boolean;
}

export interface NotApproved {
  status: ApplicationStatus;
  verdictBy: VerdictGiver | null;
  verdictAt: string | null;
  verdictReason: string | null;
  undecided: boolean;
}

export function notApprovedWarning(why: NotApproved): string {
  const verdict =
    verdictGiverLine({ ...why, review: { undecided: why.undecided } }) ?? statusLabel(why.status);
  return `Not approved: ${verdict}.`;
}

export interface PlacementContext {
  date: string;
  tier: string;
  seat: Seat;
  datesHeld: readonly string[];
  marketCeiling: number | null;
}

export function seatIsWholeTable(seat: string): boolean {
  return !seat.toLowerCase().includes('half');
}

export function seatLabel(seat: Seat): string {
  if (seat === FULL_TABLE) return 'The whole table';
  return seat === HALF_TABLE_LEFT ? 'The left half' : 'The right half';
}

export function tableInWords(tableCode: string, seat: string): string {
  if (seatIsWholeTable(seat)) return `${tableCode}, a whole table`;
  if (seat === HALF_TABLE_LEFT) return `${tableCode}, left half`;
  if (seat === HALF_TABLE_RIGHT) return `${tableCode}, right half`;
  return `${tableCode}, half`;
}

export function acceptsTierOn(vendor: PlaceableVendor, date: string, tier: string): boolean {
  if (!tier || Object.keys(vendor.acceptedTiersByDate).length === 0) return true;
  return (vendor.acceptedTiersByDate[date] ?? []).includes(tier);
}

export function seatWarnings(
  vendor: PlaceableVendor | undefined,
  date: string,
  tier: string,
  seat: Seat,
): string[] {
  if (!vendor) return [];
  const warnings: string[] = [];

  if (vendor.availableDates.includes(date) && !acceptsTierOn(vendor, date, tier)) {
    warnings.push(`They did not accept the ${tier} tier on this date, which sets their price.`);
  }

  const whole = seatIsWholeTable(seat);
  if (vendor.tableChoice === 'full' && !whole) {
    warnings.push('They asked for a whole table. This gives them half of one.');
  } else if (vendor.tableChoice === 'half' && whole) {
    warnings.push('They asked to share a table. This gives them a whole one.');
  }

  return warnings;
}

export function placementWarnings(
  vendor: PlaceableVendor | undefined,
  placement: PlacementContext,
): string[] {
  if (!vendor) return [];
  const { date, tier, seat, datesHeld, marketCeiling } = placement;
  const warnings: string[] = [];

  if (vendor.notApproved) warnings.push(notApprovedWarning(vendor.notApproved));

  const offersNoDateUnasked = vendor.addedByHand && vendor.availableDates.length === 0;
  if (offersNoDateUnasked && !vendor.tableChoice) {
    warnings.push('Added by hand: they gave no answers to check this seat against.');
  }

  if (!offersNoDateUnasked && !vendor.availableDates.includes(date)) {
    warnings.push('They did not say they were available on this date.');
  }

  warnings.push(...seatWarnings(vendor, date, tier, seat));

  const dates = new Set([...datesHeld, date]).size;
  const gives = `This gives them ${dates} ${dates === 1 ? 'date' : 'dates'}`;
  if (vendor.maxDates !== null && dates > vendor.maxDates) {
    warnings.push(`${gives}; they asked for at most ${vendor.maxDates}.`);
  }
  if (marketCeiling !== null && dates > marketCeiling) {
    warnings.push(`${gives}; the market allows at most ${marketCeiling} per vendor.`);
  }

  return warnings;
}

export interface CandidateGroups {
  fits: PlaceableVendor[];
  overrides: PlaceableVendor[];
  notApproved: PlaceableVendor[];
  addedByHand: PlaceableVendor[];
}

export function groupCandidates(
  vendors: readonly PlaceableVendor[],
  place: Omit<PlacementContext, 'seat' | 'datesHeld'> & { seat: Seat | null },
  datesHeldBy: (email: string) => readonly string[],
): CandidateGroups {
  const groups: CandidateGroups = { fits: [], overrides: [], notApproved: [], addedByHand: [] };
  for (const vendor of vendors) {
    if (vendor.notApproved) {
      groups.notApproved.push(vendor);
      continue;
    }
    if (vendor.addedByHand) {
      groups.addedByHand.push(vendor);
      continue;
    }
    const warnings = placementWarnings(vendor, {
      ...place,
      seat: place.seat ?? (vendor.tableChoice === 'half' ? HALF_TABLE_LEFT : FULL_TABLE),
      datesHeld: datesHeldBy(vendor.email),
    });
    (warnings.length ? groups.overrides : groups.fits).push(vendor);
  }
  return groups;
}

export type PlanOrder = Parameters<typeof sectionsInPlanOrder>[1];

export function seatHeldBy(row: MarketTableRow, email: string): Seat {
  if (rowStatus(row).isFull) return FULL_TABLE;
  return row.assignmentSlots?.[0] === email ? HALF_TABLE_LEFT : HALF_TABLE_RIGHT;
}

function tablesInOrder(rows: readonly MarketTableRow[], date: string, plan: PlanOrder) {
  return sectionsOnTheGrid(
    rows.filter((row) => row.date === date),
    plan,
  ).flatMap((group) => group.rows);
}

export interface SeatedVendor {
  email: string;
  tableCode: string;
  section: string;
  tier: string;
  seat: Seat;
}

export function seatedOn(
  rows: readonly MarketTableRow[],
  date: string,
  plan: PlanOrder,
): SeatedVendor[] {
  const seated: SeatedVendor[] = [];
  const seen = new Set<string>();
  for (const row of tablesInOrder(rows, date, plan)) {
    for (const email of row.assignmentSlots ?? []) {
      if (!email || seen.has(email)) continue;
      seen.add(email);
      seated.push({
        email,
        tableCode: row.tableCode,
        section: row.section,
        tier: row.tier,
        seat: seatHeldBy(row, email),
      });
    }
  }
  return seated;
}

export interface EmptySeat {
  tableCode: string;
  section: string;
  location: string;
  tier: string;
  seat: Seat | null;
}

export function emptySeatsOn(
  rows: readonly MarketTableRow[],
  date: string,
  plan: PlanOrder,
  leaving: string | null,
): EmptySeat[] {
  const empty: EmptySeat[] = [];
  for (const row of tablesInOrder(rows, date, plan)) {
    if (row.tableCode === leaving) continue;
    const status = rowStatus(row);
    if (status.label === 'assigned') continue;
    const seat =
      status.label === 'empty' ? null : status.leftEmail ? HALF_TABLE_RIGHT : HALF_TABLE_LEFT;
    const { tableCode, section, location, tier } = row;
    empty.push({ tableCode, section, location, tier, seat });
  }
  return empty;
}

export function seatAMoveKeeps(heldSeat: Seat, freeSeat: Seat | null): Seat {
  if (freeSeat) return freeSeat;
  return heldSeat === FULL_TABLE ? FULL_TABLE : HALF_TABLE_LEFT;
}
