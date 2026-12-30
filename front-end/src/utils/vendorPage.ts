import type {
  ApplicantApplication,
  ApplicantSeat,
  Market,
  OrganizationLook,
} from '@/assets/types/datatypes';
import { IntakeMode, MarketPhase } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { APPLICANT_READ_TIMEOUT_MS } from '@/utils/applicantApi';
import { outcomeHeadline } from '@/utils/applicantOutcome';

export interface VendorPageInfo {
  marketName: string;
  intakeMode: IntakeMode;
  phase: MarketPhase;
  takesApplications: boolean;
  resultsPublished: boolean;
  marketDates: string[];
  ended: boolean;
  rememberUntil: string | null;
  mapOpen: boolean;
  selfCheckIn?: boolean;
  look: OrganizationLook | null;
}

export interface VendorPageRead {
  page: VendorPageInfo | null;
  notFound: boolean;
  failed: boolean;
}

export async function fetchVendorPage(marketSlug: string): Promise<VendorPageRead> {
  try {
    const { data } = await api.get(`/public/markets/${marketSlug}/vendor-page`, {
      timeout: APPLICANT_READ_TIMEOUT_MS,
    });
    return { page: data as VendorPageInfo, notFound: false, failed: false };
  } catch (err: unknown) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    return { page: null, notFound: status === 404, failed: status !== 404 };
  }
}

export function publicLogoPath(marketSlug: string, look: OrganizationLook | null): string | null {
  if (!look?.logoVersion) return null;
  return `/public/markets/${encodeURIComponent(marketSlug)}/logo?v=${encodeURIComponent(look.logoVersion)}`;
}

export type MarketPageShows = 'map' | 'call' | 'notice';

export function marketPageShows(
  page: Pick<VendorPageInfo, 'mapOpen' | 'intakeMode' | 'takesApplications'>,
): MarketPageShows {
  if (page.mapOpen) return 'map';
  if (page.intakeMode === IntakeMode.Form && page.takesApplications) return 'call';
  return 'notice';
}

export const MARKET_ENDED = 'This market has ended.';
export const MAP_NOT_PUBLISHED = "The map isn't published yet.";
export const APPLICATIONS_CLOSED = 'Applications are closed.';

export function marketPageNotice(page: Pick<VendorPageInfo, 'phase' | 'resultsPublished'>): string {
  if (page.phase === MarketPhase.Archived) return MARKET_ENDED;
  if (page.resultsPublished) return MAP_NOT_PUBLISHED;
  return APPLICATIONS_CLOSED;
}

export type ApplicationSection = 'apply' | 'edit' | 'answers' | 'closed' | 'none';

export function applicationSection(
  page: Pick<VendorPageInfo, 'intakeMode' | 'takesApplications'>,
  application: ApplicantApplication | null,
): ApplicationSection {
  if (page.intakeMode !== IntakeMode.Form) return 'none';
  if (!application) return page.takesApplications ? 'apply' : 'closed';
  return page.takesApplications ? 'edit' : 'answers';
}

export function statusHeadline(application: ApplicantApplication | null): string | null {
  if (!application) return null;
  return outcomeHeadline(application) ?? 'Submitted';
}

export const NO_APPLICATION_CLOSED =
  'You have no application at this market, and it is not taking applications.';

export function noVendorAtThisAddress(marketName: string): string {
  return `There's no application from this address at ${marketName}. Use the address you gave on the market's form, or ask the organizer.`;
}

type MarketState = Pick<Market, 'intakeMode' | 'phase' | 'resultsPublished' | 'phasesReached'>;

function reachedMarketDays(market: MarketState): boolean {
  return (
    market.phase === MarketPhase.MarketDays ||
    (market.phasesReached ?? []).includes(MarketPhase.MarketDays)
  );
}

export function hasVendorPage(market: MarketState): boolean {
  if (!market.phase || market.phase === MarketPhase.Draft) return false;
  if (market.intakeMode === IntakeMode.Form) return true;
  return vendorsWereTold(market);
}

export function vendorsWereTold(market: MarketState): boolean {
  return Boolean(market.resultsPublished) || reachedMarketDays(market);
}

export function sharesVendorPage(market: MarketState): boolean {
  if (!hasVendorPage(market)) return false;
  return market.phase !== MarketPhase.Archived || reachedMarketDays(market);
}

export type CheckInMode = 'door' | 'record' | 'none';

export interface CheckInSection {
  mode: CheckInMode;
  today: ApplicantSeat | null;
  others: ApplicantSeat[];
}

export function checkInSection(
  page: Pick<VendorPageInfo, 'phase' | 'ended'>,
  application: Pick<ApplicantApplication, 'seats'> | null,
  today: string,
): CheckInSection {
  const seats = [...(application?.seats ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  if (!seats.length) return { mode: 'none', today: null, others: [] };
  if (page.phase === MarketPhase.MarketDays) {
    return {
      mode: 'door',
      today: seats.find((seat) => seat.date === today) ?? null,
      others: seats.filter((seat) => seat.date !== today),
    };
  }
  if (page.ended) return { mode: 'record', today: null, others: seats };
  return { mode: 'none', today: null, others: [] };
}

export const SELF_CHECK_IN_OFF =
  'Vendors are checked in and out by an organizer at this market. Ask at the door.';

export const CHECKED_IN_AT_THE_DOOR = 'An organizer checks you in at the door.';
export const CHECKED_OUT_AT_THE_DOOR = 'An organizer checks you out at the door.';

export function onlyOrganizersCheckIn(
  page: Pick<VendorPageInfo, 'phase' | 'selfCheckIn'>,
): boolean {
  return page.phase === MarketPhase.MarketDays && !page.selfCheckIn;
}

export function atTheDoorLine(
  seat: Pick<ApplicantSeat, 'checkedInAt' | 'checkedOutAt'>,
): string | null {
  if (!seat.checkedInAt) return CHECKED_IN_AT_THE_DOOR;
  return seat.checkedOutAt ? null : CHECKED_OUT_AT_THE_DOOR;
}

export function cameAndLeft(
  seat: Pick<ApplicantSeat, 'checkedInAt' | 'checkedOutAt'>,
  timeOf: (at: string) => string,
): string | null {
  if (!seat.checkedInAt) return null;
  const came = `checked in at ${timeOf(seat.checkedInAt)}`;
  return seat.checkedOutAt ? `${came}, checked out at ${timeOf(seat.checkedOutAt)}` : came;
}

export const CHECK_IN_NOT_YET = "Check-in opens when the market's days begin.";
export const CHECK_IN_ENDED = 'This market has ended, so check-in is closed.';
export const NO_TABLE_TODAY = 'You have no table today, so you are not checked in.';

export function scannedCodeRefusal(
  page: Pick<VendorPageInfo, 'phase'>,
  application: Pick<ApplicantApplication, 'seats'> | null,
  today: string,
): string | null {
  if (page.phase === MarketPhase.Archived) return CHECK_IN_ENDED;
  if (page.phase !== MarketPhase.MarketDays) return CHECK_IN_NOT_YET;
  const seat = (application?.seats ?? []).find((s) => s.date === today);
  return seat ? null : NO_TABLE_TODAY;
}
