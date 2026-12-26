import type { Market } from '@/assets/types/datatypes';

export const MarketAction = {
  Read: 'read',
  ReadHistory: 'read-history',
  ExportCsv: 'export-csv',
  ChangeSetup: 'change-setup',
  ChangeForm: 'change-form',
  ImportApplications: 'import-applications',
  GiveVerdicts: 'give-verdicts',
  ChangeVerdicts: 'change-verdicts',
  ChooseReviewers: 'choose-reviewers',
  ReviewWhenChosen: 'review-when-chosen',
  MovePhase: 'move-phase',
  StopApplications: 'stop-applications',
  PublishResults: 'publish-results',
  AddVendor: 'add-vendor',
  WriteVendorNotes: 'write-vendor-notes',
  UpdateVendorInfo: 'update-vendor-info',
  UpdateAssignmentOrPriceInfo: 'update-assignment-or-price-info',
  Assign: 'assign',
  RecordPayment: 'record-payment',
  ChangeOwed: 'change-owed',
  AdjustPaid: 'adjust-paid',
  CheckIn: 'check-in',
  ConnectDiscord: 'connect-discord',
  PublishMap: 'publish-map',
  ManageEditorsAndViewers: 'manage-editors-and-viewers',
  ManageAdmins: 'manage-admins',
  HandOnMarket: 'hand-on-market',
  DeleteMarket: 'delete-market',
  ChangeTheTable: 'change-the-table',
} as const;

export type MarketAction = (typeof MarketAction)[keyof typeof MarketAction];

export const UNANSWERED = 'This is not yours to do on this market.';

export function actionRefusal(
  market: Pick<Market, 'actionRefusals'> | null | undefined,
  action: MarketAction | null | undefined,
): string | null {
  const answers = market?.actionRefusals;
  if (!answers || !action || !(action in answers)) return UNANSWERED;
  return answers[action] ?? null;
}

export function mayTake(
  market: Pick<Market, 'actionRefusals'> | null | undefined,
  action: MarketAction | null | undefined,
): boolean {
  return actionRefusal(market, action) === null;
}
