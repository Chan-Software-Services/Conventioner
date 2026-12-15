import type { MarketAction } from '@/utils/marketActions';

export enum MarketRole {
  Owner = 'owner',
  Admin = 'admin',
  Editor = 'editor',
  Viewer = 'viewer',
}

export enum MarketPhase {
  Draft = 'draft',
  /**
   * The one stage where applications arrive and are reviewed (E38/F04/S01): "Review" on a Google
   * Form market, "Applications" on one whose vendors apply on its page (`pathPhaseLabel`).
   */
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

export interface ThemeObject {
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string;
}

/**
 * One rule in the ordered list that decides who is placed first when demand exceeds tables.
 *
 * A rule names a `target` - the key of one of the organizer's own form questions - and carries
 * its own `ordering`, a arrangement of that question's answers, best first. How to order a
 * target follows from that target's type, so there is no separate data type to declare: the
 * dropdown that used to ask for one let an organizer mark a text field as a number and get
 * silence.
 */
export interface PriorityObject {
  id: number;
  target: string | null;
  ordering: string[];
  direction: PriorityDirection | null;
}

/** Which end of an ordered target sorts first. Derived from the target's type, never declared. */
export enum PriorityDirection {
  Ascending = 'ascending',
  Descending = 'descending',
}

/** An organizer need not list every answer: whatever they leave out sorts where this sits. */
export const ALL_OTHERS = '<All others>';

/**
 * Targets that are attributes of the application rather than questions the organizer asked.
 *
 * First come, first served is probably the most common tiebreaker there is, and no form question
 * can supply it - offering only fields would force organizers to fake it with a "what time is
 * it" question. The `application.` namespace can never collide with a field key, which the form
 * builder holds to `^[a-z0-9_]+$`.
 */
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
  /** Stable across renames, since a layout names its location by it (T257); minted by Location
   *  Setup as it adds the row. Absent only on a market stored before ids that neither the migration
   *  nor a write has reached yet, whose location offers no layout until it is written. */
  id?: string;
  name: string;
}

export interface SectionObject {
  /** Stable across renames, since a layout's table names its section by it (T257); minted by
   *  Section Setup as it adds the row, and absent only as `LocationObject.id` can be. Every other
   *  reader still matches a section by its name. */
  id?: string;
  name: string;
  location: LocationObject | null;
  tier: TierObject | null;
  /** On a laid-out location, the number of its layout's tables in the section, which the server
   *  derives on every write; elsewhere the count typed on Section Setup. */
  count: number;
}

export interface AssignmentOptionObject {
  /** null = the organizer set no ceiling; each vendor is bounded by their own answer. */
  maxAssignmentsPerVendor: number | null;
  maxHalfTableProportionPerSection: number | null;
}

/** One tier's price for a full table on one market day, in cents (E43/F01/S01). */
export interface TierPrice {
  tier: string;
  cents: number;
}

/** A choice question and the answers to it that meet the condition: an automatic rejection's
 *  rule, and a price group's condition (`back-end/rejection_rules.py` judges both). */
export interface AnswerCondition {
  key: string;
  answers: string[];
}

/** A row of the Pricing card above "Everyone else" (E43/F01/S02): a group the organizer names,
 *  the conditions that must all hold of a vendor's answers, and its price per tier. */
export interface PriceGroup {
  name: string;
  conditions: AnswerCondition[];
  prices: TierPrice[];
}

/** The Pricing card: the market's one currency, the half table's share, the groups, and
 *  "Everyone else"'s price per tier. */
export interface PricingObject {
  currency: string;
  halfTablePercent: number;
  /** Absent on a card saved before there were groups, which has none. */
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
  /** One layout per location (T257), written only by the layout's own save: the plan write keeps
   *  the stored ones whatever its body carries. */
  floorplans?: FloorplanObject[];
  /** Null or absent on a market never priced, which shows no price anywhere. */
  pricing?: PricingObject | null;
  /** The market's table types, which size a layout's tables (T257); kept by the plan write like
   *  `floorplans`. Absent on a market stored before them, which has none. */
  tableTypes?: TableTypeObject[];
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ModificationObject {}

export interface VendorAssignmentResult {
  email: string;
  date: string;
  tableCode: string;
  tableChoice: string; // "Full table" or "Half table - Left" or "Half table - Right"
  section: string;
  tier: string;
  location: string;
  // A pin: this seat was chosen by hand, and the solver places everyone else around it rather
  // than recomputing it. There is no separate constraint object - the pin IS this row, flagged.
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
  /** null when nobody could be scored: no vendors, or none with a date they could attend. */
  satisfactionScore: number | null;
}

export interface UnassignedTableEntry {
  table_code: string;
  table_choice: string;
}

export interface AssignmentObject {
  vendorAssignments: VendorAssignmentResult[];
  assignmentDate: string; // When the assignment was performed
  totalVendorsAssigned: number;
  totalTablesAssigned: number;
  assignmentStatistics: AssignmentStatistics | null;
}

/**
 * How vendors reach a market: imported by the organizer, or applying themselves.
 *
 * Mirrors the back end's `IntakeMode`. A market that names none is CSV, so the public applicant
 * surface is off unless the market says otherwise.
 */
export enum IntakeMode {
  Csv = 'csv',
  Form = 'form',
}

/** An approved application a run cannot place, as the refusal names it (bug 42). */
export interface IncompleteApplication {
  applicationId: string;
  applicantEmail: string;
  /** The questions it never answered, by their labels. */
  missing: string[];
}

/** A choice question and the answers to it that reject an application (E33/F03/S01). */
export type RejectionRule = AnswerCondition;

/** A question an automatic rejection may name, and the answers it offers. */
export interface RejectionQuestion {
  key: string;
  label: string;
  answers: Array<{ value: string; label: string }>;
}

/** One row of a market's table, as the market read serves it (E39/F01/S03, S04). */
export interface PermissionTableRow {
  id: string;
  group: string;
  label: string;
  /** The lowest role that may take the action on this market: that role and every one above it. */
  role: MarketRole;
  default: MarketRole;
  /** No row held, copied from the organization's default, or changed here. */
  source: 'built-in' | 'organization' | 'market';
  fixed: boolean;
  /** What the action is, after "may": "check vendors in at this market" (E39/F01/S04). */
  mayWhat: string;
  /** Who may take it here, in the words a refusal names them: "an Admin or the owner" (E38/F06/S01). */
  whoMay?: string;
}

/** A person's place in a market's organization: its owner or an admin, who run its markets, or
 *  a member, who reads them. */
export type OrganizationPlace = 'admin' | 'member';

/** One person with access to a market, as the market read serves them (E38/F12/S01). */
export interface PersonWithAccess {
  userId: string;
  email: string;
  /** The role that counts: the higher of the market's own and the organization's. */
  role: MarketRole;
  /** The role the market itself gives them, or null. */
  marketRole: MarketRole | null;
  /** Their place in the market's organization, or null. */
  organizationRole: OrganizationPlace | null;
  /** Whether the role that counts is the organization's: a market role beside it, a tie included,
   *  adds nothing while they hold their place, and only Manage organization changes it. */
  fromOrganization: boolean;
}

export interface Market {
  id: string;
  name: string;
  /** The market's public identifier, computed and persisted server-side from the name. Every
   *  public URL names it: `/<slug>` is its market page (ADR 0039) and `/<slug>/vendor` its vendor
   *  page (ADR 0022). */
  slug?: string;
  creationDate: string;
  /** Derived server-side from phase: true when phase is ``draft``, false otherwise. The
   * server overwrites whatever a PUT body carries; the field is never independently writable. */
  isDraft?: boolean;
  /** Market lifecycle phase - the single source of truth. Always derived server-side: markets
   * stored before the phase field existed report `draft` when isDraft, otherwise `archived`. */
  phase?: MarketPhase;
  roles: Record<string, MarketRole>; // Map of user_id -> role
  /** Everyone with access, which Manage market lists (E38/F12/S01): to a reader in the market's
   *  organization or who may give roles here, its people too, each at the role that counts; to
   *  anyone else, the market's own roles alone. The owner first, then by the role that counts,
   *  then by address. Served on the read of one market. */
  peopleWithAccess?: PersonWithAccess[];
  /** Whether this reader belongs to the market's organization, and so may open Manage
   *  organization. Served on the read of one market. */
  inOrganization?: boolean;
  /** Whom this reader may make a follow-up's owner (T15): everyone who holds a role on the market,
   *  named in `roles` or reached through its organization, to a reader in the organization, and
   *  the people `roles` names to anyone else. Served on the read of one market to an Editor or
   *  above. */
  peopleOnMarket?: string[];
  organizationId?: string | null;
  organizationName?: string | null; // Resolved display name from API
  theme?: ThemeObject; // Market-specific theme
  setupObject: SetupObject | null;
  modificationList: ModificationObject[];
  assignmentObject: AssignmentObject;
  /** Null on a market made with no form: `create_market` stores it so. */
  applicationForm?: ApplicationForm | null;
  /** Who reviews this market's applications (E38/F07/S02), in the order they are dealt to, each
   *  with whether they may still review here; none chosen is an empty list. Served to every
   *  reader. */
  reviewTeam?: ReviewTeam;
  /** Whom this reader may choose as a reviewer, sorted: served only to someone who may choose
   *  them, and empty for anyone else. */
  reviewerCandidates?: string[];
  resultsPublished?: boolean;
  /** How vendors reach this market. Organizer-settable while draft, frozen by the server after.
   * Absent means `csv`, which is what the server reads too. */
  intakeMode?: IntakeMode;
  /**
   * Which answers a reviewer reads first (E19/F03/S01). On the MARKET, never on the form: the form
   * freezes at the first application and an organizer learns what they needed while reviewing.
   */
  reviewHighlights?: string[];
  /** Whether the organizer chose that nothing leads the card (T206), true only while
   *  `reviewHighlights` is empty; written only by the highlights' own write. */
  nothingLeadsTheCard?: boolean;
  /** What the start from a Google Form's responses kept of the example file (E38/F02/S01), for
   *  the Questions tab to fill options from. Server-owned; absent on any market not started so. */
  exampleColumns?: ExampleColumn[];
  /** Which answers reject an application automatically (E33/F03/S01). On the market, beside the
   *  highlights: they outlast the form's lock, until the market reaches Assignment. */
  rejectionRules?: RejectionRule[];
  /** Whether the organizer chose no automatic rejections (T206), true only while there is no
   *  rule; written only by the rules' own write. */
  noAutomaticRejections?: boolean;
  /** Every question a rule may name, with the answers it offers: served, so the review setup
   *  offers exactly what the write takes (`back-end/rejection_rules.py`). */
  rejectionQuestions?: RejectionQuestion[];
  /** Why the automatic rejections can no longer change, or null while they can. */
  rejectionRulesLockReason?: string | null;
  /** The questions the price groups read (E43/F01/S03): adding a vendor asks the form's own of
   *  them, and updating any of them is the row "Update info the assignment or price reads".
   *  Served; empty on a card with no group. */
  priceReads?: string[];
  /**
   * Why the application form cannot be edited, or null when it can (E21/F02/S03). Computed by the
   * server on every read of ONE market from the D9 rule - the phase, and whether an application
   * exists - and never writable. Undefined on a read that does not carry it, such as the list.
   */
  applicationFormLockReason?: string | null;
  /**
   * Why this market cannot be started from a Google Form's responses CSV, or null when it can
   * (E24/F03): the proposal's own refusal, served on the market so the flow and the Market Setup
   * action mirror it rather than deciding it. Undefined on a read that does not carry it.
   */
  csvStartRefusal?: string | null;
  /** Why the assignment rules can no longer change, or null while they can (E22/F02/S02). */
  assignmentRulesLockReason?: string | null;
  /** Which of the solver's inputs changed since the assignment ran (E22/F03/S01). */
  assignmentOutOfDate?: string[];
  /**
   * Where the table allocation stands, judged by the server's assignment lifecycle (T316). The
   * screens read it rather than working it out from the rows, the phase or `resultsPublished`.
   * Undefined on a read that does not carry it, such as the list, which reads as `none`.
   */
  allocation?: Allocation;
  /** Hand placements at a seat the plan no longer has (bug 31); Publish is refused while any. */
  orphanedPins?: Array<{ email: string; date: string; tableCode: string }>;
  /**
   * Every phase the market is known to have entered (E26/F06/S03), served from its phase history.
   * Read with `phaseRecordComplete`: when that is false the market predates the record, and a
   * phase missing here is unknown rather than never reached.
   */
  phasesReached?: string[];
  phaseRecordComplete?: boolean;
  /**
   * What the person reading is told of every action on this market, by the id of its row in the
   * server's table (E39/F01/S02): null where they may take it, the sentence they would be refused
   * with where not. Read through `actionRefusal` and `mayTake` (`utils/marketActions.ts`), never
   * directly, so a missing answer offers nothing.
   */
  actionRefusals?: Record<string, string | null>;
  /**
   * The market's table itself, every row in order (E39/F01/S03): the role it asks, its built-in
   * default, where the role came from and whether it is fixed. For Manage market to show; a
   * control asks `actionRefusals`, never this. Undefined on the list.
   */
  permissionTable?: PermissionTableRow[];
  /**
   * Why the person reading may change nothing on this market, or null while they may change
   * something (E26/F06/S01, E39/F01/S02): archived, or none of the table's changing actions is
   * theirs. The frame says it once for every page (T15). Undefined on the list.
   */
  readOnlyReason?: string | null;
  /** Why the review has closed, or null while verdicts may still be given (E36/F01/S01). */
  verdictsSettledReason?: string | null;
  /** Why no vendor may be added by hand in this phase, or null while one may (E36/F03/S01). */
  addingVendorsReason?: string | null;
  /**
   * Why results cannot be published yet whoever may publish them, or null when they can
   * (E36/F04/S01): a form market in assignment with a current run.
   */
  publishWaitsReason?: string | null;
  /** Why the assignment cannot be run now, or null while it can (E36/F04/S02). */
  assignRefusalReason?: string | null;
  /** How many vendors will read each outcome, while results may be published; else null. */
  publishOutcomes?: { haveATable: number; notAssigned: number } | null;
  /**
   * What would refuse each move open from this phase, judged by the guards the move runs; empty
   * for a move that would succeed (E31/F02/S01). Served so a screen says no before the click.
   */
  transitionBlockers?: Record<string, PreconditionResult[]>;
  /** Whether the organizer has stopped taking applications inside the stage (E38/F04/S02). */
  applicationsStopped?: boolean;
  /**
   * The market's self check-in switch (T496): whether its vendors check themselves in and out on
   * their vendor page. Off until someone turns it on, so absent reads as off.
   */
  vendorSelfCheckIn?: boolean;
  /**
   * Why taking applications cannot be stopped or resumed now, or null while it can: served so the
   * rail offers the action exactly when the endpoint would take it (E38/F04/S02).
   */
  applicationsStopReason?: string | null;
  /** Why the setup on Market Setup can no longer change, or null in draft (E31/F01/S02). */
  setupLockReason?: string | null;
  /**
   * How many times the plan was written (T274). Market Setup sends back the revision its copy came
   * from with every plan save, and a save from an older copy is refused (ADR 0024).
   */
  planRevision?: number;
  /** The Discord server this market is connected to, and what its card chose (E46/F01/S02). */
  discord?: DiscordConnection | null;
  /** Whether this Conventioner has Discord's values; the Discord card offers nothing without. */
  discordSetUp?: boolean;
  /** Each vendor the last "Check Discord" kept, as the pages show them, worked out by the server
   *  (`shown_vendors` in `back-end/api/discord_connection.py`, E46/F01/S05); none before a check. */
  discordVendors?: ServedDiscordVendor[];
  /** What the public map shows, and whether it is on (T422); null until first set, and written
   *  only by `PUT /markets/:id/public-map`. */
  publicMap?: PublicMapSettings | null;
}

/** A market's public map settings (T422): each question is the key of a short text question of
 *  the market's form, or null where none is chosen. */
export interface PublicMapSettings {
  enabled: boolean;
  nameQuestion: string | null;
  websiteQuestion: string | null;
  instagramQuestion: string | null;
}

/**
 * A market's Discord connection as stored (E46/F01/S02). Discord's ids are strings. A market
 * disconnected keeps only its username question; every other field is then absent.
 */
export interface DiscordConnection {
  guildId?: string;
  guildName?: string;
  roleId?: string;
  roleName?: string;
  /** The key of the form's text question that holds each vendor's Discord username. */
  usernameQuestion?: string;
  inviteLink?: string;
  /** When "Check Discord" last read the server's members (E46/F01/S03); what it found of each
   *  vendor, the pages read from the market's `discordVendors`. */
  checkedAt?: string;
  /** The last "Give roles" run (E46/F01/S04), its report (`discordRoles.ts` reads it). */
  roleRun?: DiscordRoleRun;
}

/** A "Give roles" run as kept: when, the role by its name then, and each assigned vendor's end. */
export interface DiscordRoleRun {
  ranAt: string;
  roleName?: string | null;
  outcomes: { applicationId: string; outcome: string; reason?: string | null }[];
}

/** A member of the server who may be a vendor (E46/F01/S05): their username, which confirming
 *  saves as the vendor's answer, and the names that looked like it. */
export interface DiscordPossibleMatch {
  username: string;
  displayName?: string | null;
  nick?: string | null;
}

/** One vendor as the server says the pages show them (E46/F01/S05): the check's `state`, what is
 *  `shown` (the state, `possible_match` or `check_again`), the members still offered, and how many
 *  more looked alike than were kept. */
export interface ServedDiscordVendor {
  applicationId: string;
  state: string;
  shown: string;
  possibleMatches: DiscordPossibleMatch[];
  moreMatches: number;
}

/** A role of the connected server, as `GET /markets/:id/discord/roles` serves it. */
export interface DiscordRole {
  id: string;
  name: string;
  /** Whether it sits below the bot's own highest role, the only roles a bot may give. */
  belowBot: boolean;
}

export type OrganizationRoleType = 'owner' | 'admin' | 'member';

/** One of an organization's admins or members, as the organizations read serves them. */
export interface OrganizationPerson {
  userId: string;
  email: string;
}

export interface Organization {
  id: string;
  name: string;
  ownerEmail?: string; // Resolved display (from API)
  /** Its admins and members, each with their id, in the stored order, an account that is gone left
   *  out (T204): a row is keyed and removed by its own `userId`, never by its place in the list. */
  adminPeople: OrganizationPerson[];
  memberPeople: OrganizationPerson[];
  theme?: ThemeObject; // Organization theming
  userRole?: OrganizationRoleType; // Current user's role (from API, for Manage button)
  /** The table each market created in it starts with, copied (E39/F02/S01). */
  defaultPermissionTable?: PermissionTableRow[];
  /** How many markets it holds, counted from the markets themselves (E38/F15/S01): its card and
   *  Remove's confirmation say it. */
  marketCount: number;
  /** For each admin and member who holds a role of their own on some of its markets, how many:
   *  removing them from it leaves those. */
  marketsWithOwnRole: Record<string, number>;
  /** Whether it may create markets (T832): only the server's answer, which an organization made
   *  before approvals began lacks until the migration approves it. */
  approved: boolean;
}

/**
 * An invitation waiting for the signed-in person's address (T538, ADR 0047), as `GET /invitations`
 * serves it: a role on a market, or a place in an organization, offered by `invitedBy` until
 * `endsAt`. It gives nothing until they accept it.
 */
export interface Invitation {
  id: string;
  kind: 'market' | 'organization';
  /** The market's `id` (its uuid) or the organization's. */
  targetId: string;
  targetName: string;
  /** A market's `admin`, `editor` or `viewer`; an organization's `admin` or `member`. */
  role: string;
  /** The inviter's address. */
  invitedBy: string;
  sentAt: string;
  endsAt: string;
}

/** The roles a market's invitation may offer: never its Owner, who changes only by a transfer. */
export type MarketInvitationRole = MarketRole.Admin | MarketRole.Editor | MarketRole.Viewer;

/**
 * An invitation as the people who sent it read it (T538, ADR 0047): `POST` and `GET` of a market's
 * or an organization's `invitations` serve it, the address it waits for and the role it offers
 * until `endsAt`. `Role` is a market's `MarketInvitationRole`, or an organization's place.
 */
export interface SentInvitation<Role extends string = string> {
  id: string;
  /** The address invited, as the server keeps every address: trimmed and in lower case. */
  email: string;
  /** A market's `admin`, `editor` or `viewer`; an organization's place, `admin` or `member`. */
  role: Role;
  /** The inviter's address. */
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
  /** Not complete: someone must reach out to the applicant first (E34/F02/S01). Undecided. */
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

/**
 * A single editable field in an application form. Keys with the reserved `essential_`
 * prefix are rejected by both front-end validation and the back-end API; see
 * `essential_fields.py` and `front-end/src/utils/applicationForm.ts`.
 */
export interface FormField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
  helpText?: string;
  order: number;
}

/**
 * One column of the file a market was started from (E38/F02/S01): a question the start made, or a
 * column it left out. Its options are only the answers at least 3 applicants gave that name nobody;
 * its answers, when it has them, are every answer that names nobody (ADR 0023).
 */
export interface ExampleColumn {
  headers: string[];
  /** The key a question made from it has, or would have: how a question finds its column. */
  key: string;
  label: string;
  helpText?: string | null;
  type: string;
  /** Whether the start made it a question, rather than left it out. */
  question: boolean;
  /** Its answers read as one choice (whole answers), and as several (the options inside them). */
  options: { select: string[]; multiSelect: string[] };
  /**
   * Every answer the file gave, read the same two ways, most chosen first: what an option's list
   * offers. Served only to someone who may change the form, while it can still change; no key means
   * the common `options` are all there is.
   */
  answers?: { select: string[]; multiSelect: string[] };
}

/**
 * What the essential form questions offer. Derived from the market plan (dates, sections,
 * floorplan table types); once an applicant records an answer, the back end freezes it onto
 * the stored form so the questions can never move under recorded answers.
 */
export interface EssentialFormOptions {
  dates: string[];
  sections: string[];
  tableTypes: string[];
  tiers: string[];
  /**
   * Essential questions this market has declared it does not ask (E01/F06). Only rankings may
   * appear; see `UNASKABLE_ESSENTIAL_KEYS` in `essentialFields.ts`.
   */
  unasked?: string[];
}

export interface ApplicationForm {
  fields: FormField[];
  publishedAt?: string;
  /** Server-owned frozen offering; null/undefined until the first applicant answer. */
  essentialOptions?: EssentialFormOptions | null;
  /** The organizer's declaration, durable and settable - unlike the derived `essentialOptions`. */
  unaskedEssentials?: string[];
}

/**
 * Why an application's table-share request pairs nobody (E27/F01/S03), or, for one that stands,
 * another applicant it named and did not use, served on the organizer's
 * applications list and derived from the market's other applications when read. `address` is the
 * one the request named; there is none when the answer held no address.
 */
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

/** An organizer's update of one of a vendor's answers (E41/F01/S01). */
export interface AnswerUpdate {
  value: unknown;
  by: { userId?: string | null; email: string };
  at: string;
  /** What the vendor had written when the update was made. */
  over: unknown;
  /** What the vendor's answer is now: a re-import or their own edit may have changed it. */
  theyWrote: unknown;
  /** Whether what they wrote has changed since the update was made over it. */
  changedSince: boolean;
}

/** A market's chosen reviewers, as the market read serves them (E38/F07/S02). */
export interface ReviewTeam {
  reviewers: Array<{ email: string; able: boolean }>;
}

/**
 * Where a vendor came from, as the server reads it (ADR 0037): the market's page, a form file, or
 * added by an organizer, who may later import their answers, which makes them imported.
 */
export type ApplicationOrigin = 'applied' | 'imported' | 'added';

/**
 * An application's review state, as the server serves it on every application an organizer reads
 * (ADR 0037, `review_team.review_of`): what every screen reads to decide anything, never the stored
 * `status`, which keeps old spellings and stays only for the labels and for comparing with the
 * status a write would give.
 */
export interface ApplicationReview {
  state: 'open' | 'follow_up' | 'approved' | 'rejected';
  /** Open or a follow-up: no verdict yet. */
  undecided: boolean;
  /** The addresses whose share it is in, its reviewer first; empty with no reviewers chosen. */
  share: string[];
  /**
   * Undecided, reviewers are chosen, and the next deal would move it: open in nobody's share, or a
   * follow-up whose owner holds no role on the market, still in its chosen reviewer's share if any.
   */
  waiting: boolean;
}

export type ReviewState = ApplicationReview['state'];

export interface Application {
  id: string;
  marketId: string;
  applicantEmail: string;
  /** Absent from a vendor's own read on a Google Form market, whose page shows no application. */
  formData?: Record<string, unknown>;
  status: ApplicationStatus;
  applicationType: ApplicationType;
  mainApplicationId?: string;
  submittedAt?: string;
  updatedAt: string;
  /** Organizer's only: whose share it was dealt to (E38/F07/S02); null when it never was. */
  reviewer?: { userId?: string | null; email: string } | null;
  /** Organizer's list only: set when this applicant's table-share request pairs nobody. */
  tableShareNotice?: TableShareNotice | null;
  /** Organizer's only: who gave the verdict, and when (E34/F01/S01). Null without one. */
  verdictBy?: VerdictGiver | null;
  verdictAt?: string | null;
  /** Organizer's only: why an automatic rule rejected it (E33/F03/S02). */
  verdictReason?: string | null;
  /** Organizer's only: who is reaching out, while it needs a follow-up (E34/F02/S01). */
  followUpOwner?: { userId?: string | null; email: string } | null;
  /** Organizer's only: the reviewer looking at it, while their claim stands (E34/F03/S02). */
  heldBy?: { userId?: string | null; email: string } | null;
  /**
   * Applicant's only, once the results are out (E36/F05/S02): whether they have a table, and
   * where. Null and empty before; a verdict is never served to them.
   */
  outcome?: 'has_a_table' | 'not_assigned' | null;
  seats?: ApplicantSeat[];
  /** Applicant's only: the name they go by, as the organizer reads it; empty when they gave none. */
  vendorName?: string;
  /** Who recorded a vendor who never applied, and when (E36/F03/S01). Absent on any who applied. */
  addedBy?: { userId?: string | null; email: string } | null;
  addedAt?: string | null;
  /**
   * Organizer's only (E41/F01/S01): the answers an organizer updated, by question. `formData`
   * already reads each update in its place; this says who made it, when, and what the vendor wrote.
   */
  answerUpdates?: Record<string, AnswerUpdate>;
  /** Organizer's only: where the vendor came from. */
  origin: ApplicationOrigin;
  /** Organizer's only: the review state every screen reads. */
  review: ApplicationReview;
}

/** An application as its applicant reads it: never where the review stands (no early verdict). */
export type ApplicantApplication = Omit<Application, 'origin' | 'review'>;

/** One seat an applicant holds, as their page lists it once the results are out (E36/F05/S02). */
export interface ApplicantSeat {
  date: string;
  tableCode: string;
  tableChoice: string;
  section: string;
  location: string;
  /** When they checked in to this seat, or null when they have not. */
  checkedInAt?: string | null;
  /** When they checked out of this seat, or null when they have not (T496). */
  checkedOutAt?: string | null;
}

/** A person, or an automatic rejection rule (E33/F03), named as a verdict's giver. */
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
  /** Null, not absent, when a guard's remedy spans two places: the server always sends the key. */
  resolutionLink?: string | null;
  /** What following the link does ("Add a location"); present exactly when the link is. */
  resolutionLabel?: string | null;
  /**
   * The row of the market's actions table the remedy takes, present exactly when the link is: the
   * rail offers the link only to someone the table lets take it (T142).
   */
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

/** One of the market's table types (`setupObject.tableTypes`, T257). It has no colour: the
 *  section colours a table, the type sizes it. */
export interface TableTypeObject {
  id: string;
  name: string;
  widthMm: number;
  depthMm: number;
}

/** One table of a layout: a real table of the plan, of a section and a type, with its number
 *  (the server's `table_code_for(section.name, number)` names it). `xMm` and `yMm` are its centre from the
 *  floorplan image's top-left corner; `rotation` is degrees clockwise. `sectionId` and `number`
 *  are null on a table in no section. */
export interface FloorplanTable {
  id: string;
  sectionId: string | null;
  number: number | null;
  tableTypeId: string;
  xMm: number;
  yMm: number;
  rotation: number;
}

/** A no-table zone of a layout: a rectangle from its top-left corner, in millimetres, turned
 *  `rotation` degrees clockwise about its centre (T422); none, or 0, is square to the page. */
export interface FloorplanZone {
  id: string;
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  depthMm: number;
  rotation?: number;
}

/** How a section is drawn on a layout: `color` indexes the section palette, 1 to 8, and
 *  `labelAt` is null where the drawing places the label itself. */
export interface SectionStyle {
  sectionId: string;
  color: number;
  labelAt: { xMm: number; yMm: number } | null;
}

/** What Section Setup had typed for a section when its location's layout began. */
export interface StartingCount {
  sectionId: string;
  count: number;
}

/** A location's layout (T257): its floorplan image, its scale and the tables placed over it.
 *  `locationId` is null on a floorplan the beta saved, which is shown nowhere. */
export interface FloorplanObject {
  id: string;
  locationId: string | null;
  /** One more on every write; a write names the one it read. */
  revision: number;
  imageGridfsId?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  pdfPage?: number | null;
  /** Image pixels per millimetre. */
  scalePxPerUnit?: number | null;
  referenceLineStart?: [number, number] | null;
  referenceLineEnd?: [number, number] | null;
  referenceLineLengthMm?: number | null;
  tables: FloorplanTable[];
  zones: FloorplanZone[];
  sectionStyles: SectionStyle[];
  startingCounts: StartingCount[];
  /** Whether the layout was started after Draft and so draws the seats the plan settled rather
   *  than deciding its sections' counts (T422); set by the server alone. */
  followsPlan?: boolean;
}

/**
 * Where a market's table allocation stands, as the market read serves it (T316,
 * `back-end/assignment/lifecycle.py`, `Allocation`): nothing assigned; tables assigned by hand
 * only, with no allocation run (pins only); a run that is current or out of date (stale); results
 * published, and published then changed by hand.
 */
export type Allocation =
  'none' | 'pinned' | 'current' | 'stale' | 'published' | 'changed_since_published';

/**
 * One of the four things an assignment is made from, as the server names them in
 * `assignmentOutOfDate` (`back-end/assignment/made_from.py`, `GROUPS`).
 */
export type AssignmentInputGroup = 'rules' | 'plan' | 'applications' | 'review';
