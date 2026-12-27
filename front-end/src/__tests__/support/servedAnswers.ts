import { MarketAction } from '@/utils/marketActions';

export function answersRefusing(...refused: MarketAction[]): Record<string, string | null> {
  return Object.fromEntries(
    Object.values(MarketAction).map((action) => [
      action,
      refused.includes(action) ? `Only someone else may ${action}.` : null,
    ]),
  );
}

export const VIEWER_ANSWERS = answersRefusing(
  ...Object.values(MarketAction).filter(
    (action) =>
      action !== MarketAction.Read &&
      action !== MarketAction.ReadHistory &&
      action !== MarketAction.ExportCsv &&
      action !== MarketAction.ReviewWhenChosen,
  ),
);

export const EDITOR_ANSWERS = answersRefusing(
  MarketAction.ImportApplications,
  MarketAction.ChangeVerdicts,
  MarketAction.ChooseReviewers,
  MarketAction.MovePhase,
  MarketAction.StopApplications,
  MarketAction.PublishResults,
  MarketAction.UpdateAssignmentOrPriceInfo,
  MarketAction.ChangeOwed,
  MarketAction.AdjustPaid,
  MarketAction.ConnectDiscord,
  MarketAction.PublishMap,
  MarketAction.ManageEditorsAndViewers,
  MarketAction.ManageAdmins,
  MarketAction.HandOnMarket,
  MarketAction.DeleteMarket,
  MarketAction.ChangeTheTable,
);

export const ADMIN_ANSWERS = answersRefusing(
  MarketAction.ManageAdmins,
  MarketAction.HandOnMarket,
  MarketAction.DeleteMarket,
  MarketAction.ChangeTheTable,
);
