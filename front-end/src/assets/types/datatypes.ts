import type { MarketAction } from '@/utils/marketActions';

export enum MarketRole {
  Owner = 'owner',
  Admin = 'admin',
  Editor = 'editor',
  Viewer = 'viewer',
}

export enum MarketPhase {
  Draft = 'draft',
  Applications = 'applications',
  Assignment = 'assignment',
  Offers = 'offers',
  MarketDays = 'market_days',
  Archived = 'archived',
}

export enum OrganizationRole {
  Owner = 'owner',
  Admin = 'admin',
  Member = 'member',
}

export interface PriorityObject {
  id: number;
  target: string | null;
  ordering: string[];
  direction: PriorityDirection | null;
}

export enum PriorityDirection {
  Ascending = 'ascending',
  Descending = 'descending',
}

export const ALL_OTHERS = '<All others>';

export const BUILT_IN_PRIORITY_TARGETS = [
  {
    key: 'application.submitted_at',
    label: 'When the application arrived',
    kind: 'magnitude' as const,
    ascendingLabel: 'Earliest first',
    descendingLabel: 'Latest first',
  },
  {
    key: 'application.application_type',
    label: 'Application type',
    kind: 'arranged' as const,
    options: ['main', 'waitlist'],
  },
];

export interface MarketDateObject {
  date: string;
}

export interface TierObject {
  id: number;
  name: string;
}

export interface LocationObject {
  id?: string;
  name: string;
}

export interface SectionObject {
  id?: string;
  name: string;
  location: LocationObject | null;
  tier: TierObject | null;
  count: number;
}

export interface AssignmentOptionObject {
  maxAssignmentsPerVendor: number | null;
  maxHalfTableProportionPerSection: number | null;
}

export interface TierPrice {
  tier: string;
  cents: number;
}

export interface AnswerCondition {
  key: string;
  answers: string[];
}

export interface PriceGroup {
  name: string;
  conditions: AnswerCondition[];
  prices: TierPrice[];
}

export interface PricingObject {
  currency: string;
  halfTablePercent: number;
  groups?: PriceGroup[];
  everyoneElse: TierPrice[];
}

export interface SetupObject {
  priority: PriorityObject[];
  marketDates: MarketDateObject[];
  tiers: TierObject[];
  locations: LocationObject[];
  sections: SectionObject[];
  assignmentOptions: AssignmentOptionObject;
  floorplans?: FloorplanObject[];
  pricing?: PricingObject | null;
  tableTypes?: TableTypeObject[];
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ModificationObject {}

export interface VendorAssignmentResult {
  email: string;
  date: string;
  tableCode: string;
  tableChoice: string;
  section: string;
  tier: string;
  location: string;
  handPlaced?: boolean;
}

export interface AssignmentStatistics {
  totalVendors: number;
  totalTables: number;
  totalAssignments: number;
  totalAssignedVendors: number;
  totalAssignedTables: number;
  assignmentsPerDate: Record<string, number>;
  assignmentsPerTier: Record<string, number>;
  assignmentsPerSection: Record<string, number>;
  assignmentsPerTableChoice?: Record<string, number>;
  unassignedVendors: Record<string, unknown>[];
  unassignedTables: Record<string, UnassignedTableEntry[]>;
  satisfactionScore: number | null;
}

export interface UnassignedTableEntry {
  table_code: string;
  table_choice: string;
}

export interface AssignmentObject {
  vendorAssignments: VendorAssignmentResult[];
  assignmentDate: string;
  totalVendorsAssigned: number;
  totalTablesAssigned: number;
  assignmentStatistics: AssignmentStatistics | null;
}

export enum IntakeMode {
  Csv = 'csv',
  Form = 'form',
}

export interface IncompleteApplication {
  applicationId: string;
  applicantEmail: string;
  missing: string[];
}

export type RejectionRule = AnswerCondition;

export interface RejectionQuestion {
  key: string;
  label: string;
  answers: Array<{ value: string; label: string }>;
}

export interface PermissionTableRow {
  id: string;
  group: string;
  label: string;
  role: MarketRole;
  default: MarketRole;
  source: 'built-in' | 'organization' | 'market';
  fixed: boolean;
  mayWhat: string;
  whoMay?: string;
}

export type OrganizationPlace = 'admin' | 'member';

export interface PersonWithAccess {
  userId: string;
  email: string;
  role: MarketRole;
  marketRole: MarketRole | null;
  organizationRole: OrganizationPlace | null;
  fromOrganization: boolean;
}

export interface OrganizationLook {
  organizationName: string;
  colour: string | null;
  logoVersion: string | null;
}

export interface Market {
  id: string;
  name: string;
  slug?: string;
  creationDate: string;
  isDraft?: boolean;
  phase?: MarketPhase;
  roles: Record<string, MarketRole>;
  peopleWithAccess?: PersonWithAccess[];
  inOrganization?: boolean;
  peopleOnMarket?: string[];
  organizationId?: string | null;
  organizationName?: string | null;
  organizationLook?: OrganizationLook | null;
  setupObject: SetupObject | null;
  modificationList: ModificationObject[];
  assignmentObject: AssignmentObject;
  applicationForm?: ApplicationForm | null;
  reviewTeam?: ReviewTeam;
  reviewerCandidates?: string[];
  resultsPublished?: boolean;
  intakeMode?: IntakeMode;
  reviewHighlights?: string[];
  nothingLeadsTheCard?: boolean;
  exampleColumns?: ExampleColumn[];
  rejectionRules?: RejectionRule[];
  noAutomaticRejections?: boolean;
  rejectionQuestions?: RejectionQuestion[];
  rejectionRulesLockReason?: string | null;
  priceReads?: string[];
  applicationFormLockReason?: string | null;
  csvStartRefusal?: string | null;
  assignmentRulesLockReason?: string | null;
  assignmentOutOfDate?: string[];
  allocation?: Allocation;
  orphanedPins?: Array<{ email: string; date: string; tableCode: string }>;
  phasesReached?: string[];
  phaseRecordComplete?: boolean;
  actionRefusals?: Record<string, string | null>;
  permissionTable?: PermissionTableRow[];
  readOnlyReason?: string | null;
  verdictsSettledReason?: string | null;
  addingVendorsReason?: string | null;
  publishWaitsReason?: string | null;
  assignRefusalReason?: string | null;
  publishOutcomes?: { haveATable: number; notAssigned: number } | null;
  transitionBlockers?: Record<string, PreconditionResult[]>;
  applicationsStopped?: boolean;
  vendorSelfCheckIn?: boolean;
  applicationsStopReason?: string | null;
  setupLockReason?: string | null;
  planRevision?: number;
  discord?: DiscordConnection | null;
  discordSetUp?: boolean;
  discordVendors?: ServedDiscordVendor[];
  publicMap?: PublicMapSettings | null;
}

export interface PublicMapSettings {
  enabled: boolean;
  nameQuestion: string | null;
  websiteQuestion: string | null;
  instagramQuestion: string | null;
}

export interface DiscordConnection {
  guildId?: string;
  guildName?: string;
  roleId?: string;
  roleName?: string;
  usernameQuestion?: string;
  inviteLink?: string;
  checkedAt?: string;
  roleRun?: DiscordRoleRun;
}

export interface DiscordRoleRun {
  ranAt: string;
  roleName?: string | null;
  outcomes: { applicationId: string; outcome: string; reason?: string | null }[];
}

export interface DiscordPossibleMatch {
  username: string;
  displayName?: string | null;
  nick?: string | null;
}

export interface ServedDiscordVendor {
  applicationId: string;
  state: string;
  shown: string;
  possibleMatches: DiscordPossibleMatch[];
  moreMatches: number;
}

export interface DiscordRole {
  id: string;
  name: string;
  belowBot: boolean;
}

export type OrganizationRoleType = 'owner' | 'admin' | 'member';

export interface OrganizationPerson {
  userId: string;
  email: string;
}

export interface Organization {
  id: string;
  name: string;
  ownerEmail?: string;
  adminPeople: OrganizationPerson[];
  memberPeople: OrganizationPerson[];
  userRole?: OrganizationRoleType;
  defaultPermissionTable?: PermissionTableRow[];
  marketCount: number;
  marketsWithOwnRole: Record<string, number>;
  approved: boolean;
}

export interface Invitation {
  id: string;
  kind: 'market' | 'organization';
  targetId: string;
  targetName: string;
  role: string;
  invitedBy: string;
  sentAt: string;
  endsAt: string;
}

export type MarketInvitationRole = MarketRole.Admin | MarketRole.Editor | MarketRole.Viewer;

export interface SentInvitation<Role extends string = string> {
  id: string;
  email: string;
  role: Role;
  invitedBy: string;
  sentAt: string;
  endsAt: string;
}

export interface VendorAttendance {
  marketId: string;
  vendorEmail: string;
  date: string;
  checkedInAt: string;
}

export enum ApplicationStatus {
  Open = 'open',
  UnderReview = 'under_review',
  ReviewerApproved = 'reviewer_approved',
  ReviewerRejected = 'reviewer_rejected',
  NeedsFollowUp = 'needs_follow_up',
  Unassigned = 'unassigned',
  Assigned = 'assigned',
  AssignmentSent = 'assignment_sent',
  VendorAccepted = 'vendor_accepted',
  VendorRefused = 'vendor_refused',
  Cancelled = 'cancelled',
}

export enum ApplicationType {
  Main = 'main',
  Waitlist = 'waitlist',
}

export interface FormField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
  helpText?: string;
  order: number;
}

export interface ExampleColumn {
  headers: string[];
  key: string;
  label: string;
  helpText?: string | null;
  type: string;
  question: boolean;
  options: { select: string[]; multiSelect: string[] };
  answers?: { select: string[]; multiSelect: string[] };
}

export interface EssentialFormOptions {
  dates: string[];
  sections: string[];
  tableTypes: string[];
  tiers: string[];
  unasked?: string[];
}

export interface ApplicationForm {
  fields: FormField[];
  publishedAt?: string;
  essentialOptions?: EssentialFormOptions | null;
  unaskedEssentials?: string[];
}

export interface TableShareNotice {
  reason:
    | 'no_address'
    | 'no_applicant'
    | 'partner_wants_full_table'
    | 'partner_not_accepted'
    | 'partner_asked_for_someone_else'
    | 'another_named_not_used';
  address?: string;
}

export interface AnswerUpdate {
  value: unknown;
  by: { userId?: string | null; email: string };
  at: string;
  over: unknown;
  theyWrote: unknown;
  changedSince: boolean;
}

export interface ReviewTeam {
  reviewers: Array<{ email: string; able: boolean }>;
}

export type ApplicationOrigin = 'applied' | 'imported' | 'added';

export interface ApplicationReview {
  state: 'open' | 'follow_up' | 'approved' | 'rejected';
  undecided: boolean;
  share: string[];
  waiting: boolean;
}

export type ReviewState = ApplicationReview['state'];

export interface Application {
  id: string;
  marketId: string;
  applicantEmail: string;
  formData?: Record<string, unknown>;
  status: ApplicationStatus;
  applicationType: ApplicationType;
  mainApplicationId?: string;
  submittedAt?: string;
  updatedAt: string;
  reviewer?: { userId?: string | null; email: string } | null;
  tableShareNotice?: TableShareNotice | null;
  verdictBy?: VerdictGiver | null;
  verdictAt?: string | null;
  verdictReason?: string | null;
  followUpOwner?: { userId?: string | null; email: string } | null;
  heldBy?: { userId?: string | null; email: string } | null;
  outcome?: 'has_a_table' | 'not_assigned' | null;
  seats?: ApplicantSeat[];
  vendorName?: string;
  addedBy?: { userId?: string | null; email: string } | null;
  addedAt?: string | null;
  answerUpdates?: Record<string, AnswerUpdate>;
  origin: ApplicationOrigin;
  review: ApplicationReview;
}

export type ApplicantApplication = Omit<Application, 'origin' | 'review'>;

export interface ApplicantSeat {
  date: string;
  tableCode: string;
  tableChoice: string;
  section: string;
  location: string;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
}

export interface VerdictGiver {
  kind: 'person' | 'rule';
  userId?: string | null;
  email?: string | null;
  rule?: string | null;
}

export interface PreconditionResult {
  id: string;
  passed: boolean;
  message: string;
  resolutionLink?: string | null;
  resolutionLabel?: string | null;
  resolutionAction?: MarketAction | null;
}

export interface TransitionRequest {
  toPhase: string;
}

export interface TransitionResponse {
  phase: string;
}

export interface TransitionBlockedResponse {
  error: string;
  currentPhase: string;
  targetPhase: string;
  blockers: PreconditionResult[];
}

export interface User {
  id: string;
  email: string;
}

export interface TableTypeObject {
  id: string;
  name: string;
  widthMm: number;
  depthMm: number;
}

export interface FloorplanTable {
  id: string;
  sectionId: string | null;
  number: number | null;
  tableTypeId: string;
  xMm: number;
  yMm: number;
  rotation: number;
}

export interface FloorplanZone {
  id: string;
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  depthMm: number;
  rotation?: number;
}

export interface SectionStyle {
  sectionId: string;
  color: number;
  labelAt: { xMm: number; yMm: number } | null;
}

export interface StartingCount {
  sectionId: string;
  count: number;
}

export interface FloorplanObject {
  id: string;
  locationId: string | null;
  revision: number;
  imageGridfsId?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  pdfPage?: number | null;
  scalePxPerUnit?: number | null;
  referenceLineStart?: [number, number] | null;
  referenceLineEnd?: [number, number] | null;
  referenceLineLengthMm?: number | null;
  tables: FloorplanTable[];
  zones: FloorplanZone[];
  sectionStyles: SectionStyle[];
  startingCounts: StartingCount[];
  followsPlan?: boolean;
}

export type Allocation =
  'none' | 'pinned' | 'current' | 'stale' | 'published' | 'changed_since_published';

export type AssignmentInputGroup = 'rules' | 'plan' | 'applications' | 'review';
