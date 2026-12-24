import type { LocationQuery, Router } from 'vue-router';
import type { MarketFlow, MarketPage } from '@/utils/marketPage';
import { api } from '@/utils/api';
import {
  type ApplicationForm,
  type Market,
  MarketPhase,
  MarketRole,
} from '@/assets/types/datatypes';

export function marketPath(marketId: string, page?: MarketPage | MarketFlow): string {
  const base = `/markets/${encodeURIComponent(marketId)}`;
  return page ? `${base}/${page}` : base;
}

export function marketPagePath(slug: string): string {
  return `/${encodeURIComponent(slug)}`;
}

export function vendorPagePath(slug: string): string {
  return `${marketPagePath(slug)}/vendor`;
}

export function layoutPath(marketId: string, locationId?: string): string {
  const path = marketPath(marketId, 'layout');
  return locationId ? `${path}/${encodeURIComponent(locationId)}` : path;
}

export function resolutionPath(marketId: string, relative: string): string {
  const [page, query] = relative.replace(/^\/+/, '').split('?');
  const path = marketPath(marketId, page as MarketPage | MarketFlow);
  return query ? `${path}?${query}` : path;
}

export function isHere(
  address: string,
  here: { path: string; query?: LocationQuery } | null | undefined,
): boolean {
  if (!here) return false;
  const [path, query] = address.split('?');
  if (path !== here.path) return false;
  return [...new URLSearchParams(query ?? '')].every(([key, value]) => {
    const held = here.query?.[key];
    return (Array.isArray(held) ? held[0] : held) === value;
  });
}

export function openMarket(router: Router, market: Market): void {
  router.push(marketPath(market.id));
}

export async function fetchMarkets(): Promise<Market[]> {
  const response = await api.get('/markets');
  return ((response.data.markets || []) as unknown[]).map(parseMarketFromApi);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseMarketFromApi(market: any): Market {
  const creationDate = market.creationDate ?? market.creation_date;
  const rolesRaw = market.roles || {};
  const roles: Record<string, MarketRole> = {};
  for (const [userId, role] of Object.entries(rolesRaw)) {
    const r = String(role).toLowerCase();
    if (r === 'owner' || r === 'admin' || r === 'editor' || r === 'viewer') {
      roles[userId] = r as MarketRole;
    }
  }
  const phaseRaw = market.phase;
  const applicationForm = market.applicationForm ?? market.application_form;
  return {
    ...market,
    id: market.id,
    name: market.name,
    slug: market.slug ?? undefined,
    creationDate,
    roles,
    organizationId: market.organizationId ?? market.organization_id ?? undefined,
    organizationName: market.organizationName ?? market.organization_name ?? market.organization,
    theme: market.theme,
    isDraft: phaseRaw
      ? (phaseRaw as MarketPhase) === 'draft'
      : (market.isDraft ?? market.is_draft ?? true),
    phase: phaseRaw ? (phaseRaw as MarketPhase) : undefined,
    setupObject: {
      ...(market.setupObject ?? {}),
      priority: market.setupObject?.priority || [],
      marketDates: market.setupObject?.marketDates || [],
      tiers: market.setupObject?.tiers || [],
      locations: market.setupObject?.locations || [],
      sections: market.setupObject?.sections || [],
      tableTypes: market.setupObject?.tableTypes || [],
      assignmentOptions: {
        maxAssignmentsPerVendor:
          market.setupObject?.assignmentOptions?.maxAssignmentsPerVendor ?? null,
        maxHalfTableProportionPerSection:
          market.setupObject?.assignmentOptions?.maxHalfTableProportionPerSection ?? null,
      },
    },
    modificationList: market.modificationList || [],
    assignmentObject: market.assignmentObject || {
      vendorAssignments: [],
      assignmentDate: '',
      totalVendorsAssigned: 0,
      totalTablesAssigned: 0,
      assignmentStatistics: null,
    },
    applicationForm: applicationForm ? (applicationForm as ApplicationForm) : undefined,
    reviewTeam: market.reviewTeam ?? { reviewers: [] },
    reviewHighlights: (market.reviewHighlights ?? market.review_highlights ?? []) as string[],
    nothingLeadsTheCard: market.nothingLeadsTheCard === true,
    noAutomaticRejections: market.noAutomaticRejections === true,
    intakeMode: market.intakeMode ?? market.intake_mode ?? undefined,
    resultsPublished: market.resultsPublished ?? market.results_published ?? undefined,
    applicationFormLockReason: market.applicationFormLockReason,
    assignmentRulesLockReason: market.assignmentRulesLockReason,
    csvStartRefusal: market.csvStartRefusal,
    assignmentOutOfDate: market.assignmentOutOfDate,
    allocation: market.allocation,
    orphanedPins: market.orphanedPins ?? [],
    phasesReached: market.phasesReached,
    phaseRecordComplete: market.phaseRecordComplete,
    actionRefusals: market.actionRefusals,
    readOnlyReason: market.readOnlyReason,
    transitionBlockers: market.transitionBlockers,
    setupLockReason: market.setupLockReason,
  };
}
