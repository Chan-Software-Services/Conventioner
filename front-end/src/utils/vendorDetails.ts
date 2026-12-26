import { computed, type Ref } from 'vue';
import { api, getApiErrorMessage } from '@/utils/api';
import { fetchMarketApplications } from '@/utils/applicantApi';
import {
  ESSENTIAL_KEY_PREFIX,
  FULL_NAME_KEY,
  answerText,
  applicantName,
} from '@/utils/essentialFields';
import { getFormattedDate } from '@/utils/utils';
import { useServerRead } from '@/utils/useServerRead';
import { datesTheyNeed } from '@/utils/datesWithinReach';
import { addedLine, verdictLine } from '@/utils/verdicts';
import { priceLine } from '@/utils/pricing';
import {
  overrideIndex,
  reasonIndex,
  type OverriddenPlacement,
  type PlacementOverride,
  type PlacementReason,
  type UnplacedDate,
} from '@/utils/placementReason';
import type { VendorNames } from '@/utils/vendorIdentity';
import type {
  AnswerUpdate,
  Application,
  ApplicationStatus,
  Market,
  MarketDateObject,
  ReviewState,
  TableShareNotice as TableShareNoticeData,
} from '@/assets/types/datatypes';

interface AssignmentStatisticsResponse {
  unassignedVendors?: unknown[];
  unplacedDates?: UnplacedDate[];
  overriddenPlacements?: OverriddenPlacement[];
}

export interface MarketTableRowResponse {
  date: string;
  assignment: string[];
  location: string;
  section: string;
  tableChoice: string;
  tableCode: string;
  tier: string;
  prices?: { email: string; cents: number; group?: string | null }[];
}

export interface VendorTableAssignment {
  tableCode: string;
  tableChoice: string;
  section: string;
  tier: string;
  location: string;
  priceCents: number | null;
  priceGroup: string | null;
}

export interface VendorRow {
  rowIndex: number;
  applicationId: string;
  email: string;
  displayEmail: string;
  assignmentsByDate: Map<string, VendorTableAssignment>;
  isAssigned: boolean;
  assignedDateCount: number;
  reachableDateCount: number;
  answers: Record<string, unknown>;
  answerUpdates: Record<string, AnswerUpdate>;
  tableShareNotice: TableShareNoticeData | null;
  verdict: string | null;
  needsATable: boolean;
  status: ApplicationStatus;
  reviewState: ReviewState;
  added: boolean;
}

export interface SubmittedAnswer {
  key: string;
  label: string;
  value: string;
  update: AnswerUpdate | null;
}

function extractEmail(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw.trim();
  const obj = raw as { email?: unknown; vendorEmail?: unknown; vendor_email?: unknown };
  const candidate = obj.email ?? obj.vendorEmail ?? obj.vendor_email;
  return typeof candidate === 'string' ? candidate.trim() : '';
}

function assignmentSummary(assignment: VendorTableAssignment): string {
  const choice = assignment.tableChoice ? ` (${assignment.tableChoice})` : '';
  const parts = [`${assignment.tableCode || 'No table'}${choice}`];
  const meta = [assignment.section, assignment.tier, assignment.location]
    .filter((s) => !!s && s.trim().length > 0)
    .join(', ');
  if (meta) parts.push(meta);
  return parts.join(' - ');
}

const vendorOnDate = (email: string, date: string) => `${email.trim().toLowerCase()}|${date}`;

function priceOf(row: MarketTableRowResponse, address: string) {
  const price = row.prices?.find((each) => each.email.trim().toLowerCase() === address);
  return { priceCents: price?.cents ?? null, priceGroup: price?.group ?? null };
}

interface Placements {
  tableRows: MarketTableRowResponse[];
  servedNames: VendorNames;
  needingATable: Set<string>;
  unplacedReasons: Map<string, PlacementReason>;
  placementOverrides: Map<string, PlacementOverride[]>;
  unassignedEmails: Set<string>;
}

interface VendorDetailsRead {
  applications: Application[];
  placements: Placements | null;
  placementsRefusal: string;
}

async function readVendorDetails(id: string): Promise<VendorDetailsRead> {
  const encoded = encodeURIComponent(id);
  const placements = Promise.all([
    api.get<AssignmentStatisticsResponse>(`/markets/${encoded}/assignment-statistics`),
    api.get<{
      rows: MarketTableRowResponse[];
      vendorNames: VendorNames;
      vendors?: { email: string; needsATable: boolean }[];
    }>(`/markets/${encoded}/tables`),
  ]);
  const [applicationsRead, placementsRead] = await Promise.allSettled([
    fetchMarketApplications(id),
    placements,
  ]);
  if (applicationsRead.status === 'rejected') throw applicationsRead.reason;
  const applications = Array.isArray(applicationsRead.value) ? applicationsRead.value : [];
  if (placementsRead.status === 'rejected') {
    return {
      applications,
      placements: null,
      placementsRefusal: getApiErrorMessage(
        placementsRead.reason,
        'Where the vendors sit could not be read.',
      ),
    };
  }
  const [statsResp, tablesResp] = placementsRead.value;
  const statsList = statsResp.data?.unassignedVendors ?? [];
  return {
    applications,
    placements: {
      tableRows: Array.isArray(tablesResp.data?.rows) ? tablesResp.data.rows : [],
      servedNames: tablesResp.data?.vendorNames ?? {},
      needingATable: new Set(
        (tablesResp.data?.vendors ?? [])
          .filter((vendor) => vendor.needsATable)
          .map((vendor) => vendor.email.trim().toLowerCase()),
      ),
      unplacedReasons: reasonIndex(statsResp.data?.unplacedDates ?? []),
      placementOverrides: overrideIndex(statsResp.data?.overriddenPlacements ?? []),
      unassignedEmails: new Set(
        statsList.map((item) => extractEmail(item).toLowerCase()).filter(Boolean),
      ),
    },
    placementsRefusal: '',
  };
}

export interface VendorDetailsOptions {
  lazy?: boolean;
}

export function useVendorDetails(
  marketId: Ref<string>,
  market: Ref<Market | null | undefined>,
  options: VendorDetailsOptions = {},
) {
  const read = useServerRead<string, VendorDetailsRead>(
    () => marketId.value || null,
    readVendorDetails,
    {
      failure: 'The vendors could not be loaded.',
      refreshFailure: 'Could not update. The vendors are as they were last read.',
      lazy: options.lazy ?? true,
    },
  );

  const applications = computed<Application[]>(() => read.data.value?.applications ?? []);
  const placements = computed(() => read.data.value?.placements ?? null);
  const tableRows = computed<MarketTableRowResponse[]>(() => placements.value?.tableRows ?? []);
  const isLoading = computed(
    () => read.phase.value === 'loading' || read.phase.value === 'refreshing',
  );
  const loaded = computed(() => read.data.value !== null);
  const loadError = computed(() => read.sentence.value || read.data.value?.placementsRefusal || '');
  const placementsRead = computed(() => placements.value !== null);

  const vendorNames = computed<VendorNames>(() => {
    const names: Record<string, string> = {};
    for (const application of applications.value) {
      const email = (application.applicantEmail ?? '').trim().toLowerCase();
      const name = applicantName(application.formData as Record<string, unknown> | undefined);
      if (email && name) names[email] = name;
    }
    return { ...names, ...placements.value?.servedNames };
  });

  const legalNames = computed<VendorNames>(() => {
    const names: Record<string, string> = {};
    for (const application of applications.value) {
      const email = (application.applicantEmail ?? '').trim().toLowerCase();
      const name = String(application.formData?.[FULL_NAME_KEY] ?? '').trim();
      if (email && name) names[email] = name;
    }
    return names;
  });

  function load(): Promise<void> {
    return read.reread();
  }

  const marketDates = computed<MarketDateObject[]>(
    () => market.value?.setupObject?.marketDates ?? [],
  );

  const assignmentsByEmail = computed(() => {
    const map = new Map<string, Map<string, VendorTableAssignment>>();
    for (const row of tableRows.value) {
      if (!Array.isArray(row.assignment)) continue;
      for (const email of row.assignment) {
        const address = String(email ?? '')
          .trim()
          .toLowerCase();
        if (!address) continue;
        const inner = map.get(address) ?? new Map<string, VendorTableAssignment>();
        map.set(address, inner);
        inner.set(row.date, {
          tableCode: row.tableCode,
          tableChoice: row.tableChoice,
          section: row.section,
          tier: row.tier,
          location: row.location,
          ...priceOf(row, address),
        });
      }
    }
    return map;
  });

  const rows = computed<VendorRow[]>(() =>
    applications.value.map((application, index) => {
      const emailRaw = (application.applicantEmail ?? '').trim();
      const email = emailRaw.toLowerCase();
      const assignmentsByDate =
        assignmentsByEmail.value.get(email) ?? new Map<string, VendorTableAssignment>();
      const answers = (application.formData ?? {}) as Record<string, unknown>;
      const added = application.origin === 'added';
      return {
        rowIndex: index,
        applicationId: application.id,
        email,
        displayEmail: emailRaw || `Applicant ${index + 1}`,
        assignmentsByDate,
        isAssigned: !placements.value?.unassignedEmails.has(email) && assignmentsByDate.size > 0,
        assignedDateCount: assignmentsByDate.size,
        reachableDateCount: Math.max(
          assignmentsByDate.size,
          datesTheyNeed(
            { answers, added },
            marketDates.value.map((d) => d.date),
            market.value?.setupObject?.assignmentOptions?.maxAssignmentsPerVendor,
          ),
        ),
        answers,
        answerUpdates: application.answerUpdates ?? {},
        tableShareNotice: application.tableShareNotice ?? null,
        verdict: addedLine(application) ?? verdictLine(application),
        needsATable: placements.value?.needingATable.has(email) ?? false,
        status: application.status,
        reviewState: application.review.state,
        added,
      };
    }),
  );

  function rowFor(email: string): VendorRow | null {
    const address = email.trim().toLowerCase();
    return rows.value.find((row) => row.email === address) ?? null;
  }

  function submission(row: VendorRow): SubmittedAnswer[] {
    return (market.value?.applicationForm?.fields ?? [])
      .filter((field) => !field.key.startsWith(ESSENTIAL_KEY_PREFIX))
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((field) => {
        const update = row.answerUpdates[field.key];
        return {
          key: field.key,
          label: field.label || field.key,
          value: answerText(row.answers[field.key]) || 'Not answered',
          update: update ?? null,
        };
      });
  }

  function placementOn(row: VendorRow, date: string): string | null {
    const assignment = row.assignmentsByDate.get(date);
    return assignment ? assignmentSummary(assignment) : null;
  }

  function priceOn(row: VendorRow, date: string): string | null {
    const assignment = row.assignmentsByDate.get(date);
    const currency = market.value?.setupObject?.pricing?.currency ?? 'CAD';
    return assignment ? priceLine(assignment, currency) : null;
  }

  function reasonFor(email: string, date: string): PlacementReason | undefined {
    return placements.value?.unplacedReasons.get(vendorOnDate(email, date));
  }

  function overridesFor(email: string, date: string): PlacementOverride[] | undefined {
    return placements.value?.placementOverrides.get(vendorOnDate(email, date));
  }

  function isOrphaned(email: string, date: string): boolean {
    const target = email.trim().toLowerCase();
    return (market.value?.orphanedPins ?? []).some(
      (pin) => pin.date === date && pin.email.trim().toLowerCase() === target,
    );
  }

  return {
    applications,
    tableRows,
    vendorNames,
    legalNames,
    isLoading,
    loaded,
    loadError,
    placementsRead,
    load,
    marketDates,
    rows,
    rowFor,
    submission,
    placementOn,
    priceOn,
    reasonFor,
    overridesFor,
    isOrphaned,
  };
}

export type VendorDetails = ReturnType<typeof useVendorDetails>;

export function dateLabel(date: string): string {
  return getFormattedDate(date) ?? date;
}
