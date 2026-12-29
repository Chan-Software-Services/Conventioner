<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import {
  IntakeMode,
  MarketPhase,
  MarketRole,
  type MarketInvitationRole,
  type SentInvitation,
} from '@/assets/types/datatypes';
import AnswerValue from '@/components/AnswerValue.vue';
import BarLedger from '@/components/BarLedger.vue';
import CodeInput from '@/components/CodeInput.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import FileDropZone from '@/components/FileDropZone.vue';
import InvitationSent from '@/components/InvitationSent.vue';
import InvitationsWaiting from '@/components/InvitationsWaiting.vue';
import ListFreshness from '@/components/ListFreshness.vue';
import MoveButtons from '@/components/MoveButtons.vue';
import NewerNote from '@/components/NewerNote.vue';
import PhaseBadge from '@/components/PhaseBadge.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import RowMenu from '@/components/RowMenu.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import SignInMessage from '@/components/SignInMessage.vue';
import StepHeader from '@/components/StepHeader.vue';
import SummaryCard from '@/components/SummaryCard.vue';
import VendorNameButton from '@/components/VendorNameButton.vue';
import { OFFLINE_MESSAGE, SERVER_FAULT_MESSAGE, SESSION_ENDED_MESSAGE } from '@/utils/api';
import { ledgerRows } from '@/utils/barLedger';
import { formSteps, type FormStepId } from '@/utils/marketGuide';
import type { NewerEntry } from '@/utils/noteDraft';
import { getRoleDisplayName } from '@/utils/permissions';
import { LINK_RESENT, type SignInNotice } from '@/utils/signInNotice';
import type { SummaryFact } from '@/utils/summary';
import type { OrganizationPlace } from '@/utils/organizations';
import { useInvitationsWaiting } from '@/utils/useInvitationsWaiting';
import { getDateRange } from '@/utils/utils';
import { statusLabel } from '@/utils/verdicts';
import { vendorHeadline, type VendorNames } from '@/utils/vendorIdentity';
import LibrarySection from '../parts/LibrarySection.vue';
import LibraryPanel from '../parts/LibraryPanel.vue';
import ChoicesForYou from '../parts/ChoicesForYou.vue';
import ReadOut from '../parts/ReadOut.vue';
import { LIBRARY_PATH } from '../catalog';
import { fixture } from '../fixture';

const { applications, people, question, seats } = fixture;
const first = applications[0]!;
const second = applications[1]!;
const third = applications[2]!;
const owner = people.find((person) => person.role === 'owner') ?? people[0]!;

const longestEmail = applications.reduce(
  (widest, application) => (application.email.length > widest.length ? application.email : widest),
  '',
);

const names: VendorNames = Object.fromEntries(
  applications.map((application) => [application.email.toLowerCase(), application.name]),
);

const theirNote: NewerEntry = {
  note: 'Asked for a table by the door.\nBrings two chairs of their own.',
  editedBy: owner.email,
  editedAt: '2026-05-09T16:30:00.000Z',
  again: false,
};
const NEWER_NOTES = [
  { id: 'library-newer', label: "A colleague's note", newer: theirNote, saving: false },
  {
    id: 'library-newer-again',
    label: 'Changed again while it was shown',
    newer: { ...theirNote, editedBy: longestEmail, again: true },
    saving: false,
  },
  {
    id: 'library-newer-emptied',
    label: 'Emptied, by no address on record',
    newer: { ...theirNote, note: '', editedBy: null, editedAt: null },
    saving: false,
  },
  {
    id: 'library-newer-saving',
    label: 'While a save is out (disabled)',
    newer: theirNote,
    saving: true,
  },
];
const newerChoice = ref('nothing yet');

const MOVE_PLACES = [
  { id: 'library-move-between', label: 'Between two items', first: false, last: false },
  { id: 'library-move-first', label: 'First: Move up disabled', first: true, last: false },
  { id: 'library-move-last', label: 'Last: Move down disabled', first: false, last: true },
];
const moveChoice = ref('nothing yet');

const FAILURES = [
  { label: 'Failed: offline', message: OFFLINE_MESSAGE },
  { label: "Failed: the server's fault", message: SERVER_FAULT_MESSAGE },
  { label: 'Failed: the session ended', message: SESSION_ENDED_MESSAGE },
];
const retries = ref(0);

const PHASES = Object.values(MarketPhase);
const PATHS = [
  { label: 'On our page', mode: IntakeMode.Form },
  { label: 'From a Google Form', mode: IntakeMode.Csv },
];

const dates = getDateRange([...new Set(seats.map((seat) => seat.date))]);
const marketFacts: SummaryFact[] = [
  { label: 'Dates', value: dates },
  { label: 'Organization', value: third.business },
];
const marketFactsMissing: SummaryFact[] = [
  { label: 'Dates', value: dates },
  { label: 'Organization', value: 'No longer available', missing: true },
];
const organizationFacts: SummaryFact[] = [
  { label: 'Markets', value: '1' },
  { label: 'Owner', value: owner.email },
];
const times = (count: number) => `${count} ${count === 1 ? 'time' : 'times'}`;

const cardOpened = ref<string | null>(null);
const cardManaged = ref<string | null>(null);

const sentence = `${owner.email} changed ${people[1]!.email}'s role to ${getRoleDisplayName(people[1]!.role)}.`;

const opened = ref<string | null>(null);
const unnamed: VendorNames = {};
const longBusiness = `${first.business} Stationery, Letterpress and Hand-bound Notebooks`;

const LINE_ITEMS = [
  { id: 'owed', label: 'Change the amount owed' },
  { id: 'calculated', label: 'Use the calculated price' },
];
const ENTRY_ITEMS = [
  { id: 'edit', label: 'Edit' },
  { id: 'remove', label: 'Remove' },
];
const ACCOUNT_ITEMS = [{ id: 'sign-out', label: 'Sign out' }];
const viewChoices = reactive({ shown: true, grey: true, faded: true });
const viewItems = computed(() => [
  { id: 'shown', label: 'Show the floorplan', checked: viewChoices.shown },
  { id: 'grey', label: 'Greyscale', checked: viewChoices.grey, disabled: !viewChoices.shown },
  { id: 'faded', label: 'Faded', checked: viewChoices.faded, disabled: !viewChoices.shown },
]);
function chooseView(id: string) {
  const key = id as keyof typeof viewChoices;
  viewChoices[key] = !viewChoices[key];
  chosenItem.value = `${id}: ${viewChoices[key] ? 'ticked' : 'not ticked'}`;
}
const chosenItem = ref<string | null>(null);
const dayLabel = new Date(`${seats[0]!.date}T00:00:00`).toLocaleDateString('en-US', {
  weekday: 'long',
});

const formPathSteps = formSteps(IntakeMode.Form);
const csvPathSteps = formSteps(IntakeMode.Csv);
const step = ref<FormStepId>('essentials');
const stepLabel = computed(
  () => formPathSteps.find((candidate) => candidate.id === step.value)?.label ?? null,
);

const slug = first.business
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');
const portfolio = `https://example.com/${slug}`;

const NOTICES: { label: string; notice: SignInNotice | null; sending?: boolean }[] = [
  { label: 'Empty: no notice', notice: null },
  { label: 'Error', notice: { tone: 'error', text: 'That code is not right.' } },
  {
    label: 'Error, offering a reset',
    notice: { tone: 'error', text: 'That email and password do not match.', next: 'reset' },
  },
  {
    label: 'Error, offering the link again',
    notice: {
      tone: 'error',
      text: 'Verify your email address first: we sent you a link when you registered.',
      next: 'resend',
    },
  },
  {
    label: 'Waiting: the link is on its way (disabled)',
    notice: {
      tone: 'error',
      text: 'Verify your email address first: we sent you a link when you registered.',
      next: 'resend',
    },
    sending: true,
  },
  { label: 'Success', notice: { tone: 'success', text: LINK_RESENT } },
];
const resent = ref(0);

const noCode = ref('');
const typedCode = ref('602914');

const statusCounts = new Map<string, number>();
for (const application of applications) {
  statusCounts.set(application.status, (statusCounts.get(application.status) ?? 0) + 1);
}
const byStatus = ledgerRows(
  [...statusCounts].map(([status, count]) => ({
    label: statusLabel(status),
    value: status,
    count,
    to: { path: `${LIBRARY_PATH}/components`, query: { status } },
  })),
  applications.length,
);
const byAnswer = ledgerRows(
  question.options.map((option) => ({
    label: option.label,
    value: option.label,
    count: option.count,
  })),
  applications.length,
);
const answerCount = question.options.length;

const FILES_TAKEN = '.csv,text/csv';
const taken = ref('');

const OPENED_AT = Date.now();
const FIVE_MINUTES_BEFORE = OPENED_AT - 5 * 60 * 1000;
const COULD_NOT_UPDATE = 'Could not update. The roster is as it was last read.';
const refreshes = ref(0);

const scrolling = applications.slice(0, 40);
const shrinkingCount = ref(40);
const shrinking = computed(() => applications.slice(0, shrinkingCount.value));

const ENDS_AT = new Date(OPENED_AT + 14 * 24 * 60 * 60 * 1000).toISOString();
function invitationsOf<Role extends string>(roles: readonly Role[], count: number) {
  return people.slice(1, 1 + count).map((person, index): SentInvitation<Role> => ({
    id: `library-invitation-${index}`,
    email: person.email,
    role: roles[index % roles.length]!,
    invitedBy: owner.email,
    sentAt: new Date(OPENED_AT).toISOString(),
    endsAt: ENDS_AT,
  }));
}
function waitingOn<Role extends string>(
  served: SentInvitation<Role>[],
  withdrawals: { count: number },
) {
  return useInvitationsWaiting<Role>({
    key: () => 'library',
    fetch: async () => [...served],
    withdraw: async (_key, { id }) => {
      served.splice(
        served.findIndex((invitation) => invitation.id === id),
        1,
      );
      withdrawals.count++;
    },
  });
}
const marketWithdrawals = reactive({ count: 0 });
const marketInvitations = waitingOn<MarketInvitationRole>(
  invitationsOf([MarketRole.Admin, MarketRole.Editor, MarketRole.Viewer], 3),
  marketWithdrawals,
);
const anAdminMayWithdraw = () => true;
const organizationWithdrawals = reactive({ count: 0 });
const organizationInvitations = waitingOn<OrganizationPlace>(
  invitationsOf<OrganizationPlace>(['member', 'member', 'admin'], 60),
  organizationWithdrawals,
);
const anAdminWithdrawsMembers = (invitation: SentInvitation<OrganizationPlace>) =>
  invitation.role === 'member';
const readTries = ref(0);
const failedInvitations = useInvitationsWaiting<MarketInvitationRole>({
  key: () => 'library',
  fetch: async () => {
    readTries.value++;
    throw new Error(OFFLINE_MESSAGE);
  },
  withdraw: async () => {},
});

const invitee = people[1]!.email;
</script>

<template>
  <LibrarySection
    title="ReadFailed"
    about="Used on: every page's own read, Markets, Organizations, Applications (all and the monitor), the Assignments page, Attendance"
  >
    <LibraryPanel v-for="failure in FAILURES" :key="failure.label" :label="failure.label">
      <ReadFailed name="library" :message="failure.message" @retry="retries++" />
    </LibraryPanel>
    <LibraryPanel label="Try again, pressed">
      <ReadOut label="Read again" :value="times(retries)" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="PhaseBadge" about="Used on: Markets, on each market's row">
    <LibraryPanel v-for="path in PATHS" :key="path.mode" :label="`Each phase: ${path.label}`">
      <PhaseBadge v-for="phase in PHASES" :key="phase" :phase="phase" :intake-mode="path.mode" />
    </LibraryPanel>
    <LibraryPanel label="No phase stored (read as draft), and one this build does not know">
      <PhaseBadge :phase="null" />
      <PhaseBadge phase="paused" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="SummaryCard" about="Used on: Markets (each market's row), Organizations">
    <LibraryPanel label="A market's row: opens, with a badge and Manage" class="library-wide">
      <SummaryCard :facts="marketFacts" selectable @select="cardOpened = first.business">
        <template #name>
          <h2 :title="first.business">
            <button type="button" class="summary-card-open">{{ first.business }}</button>
          </h2>
        </template>
        <template #badge>
          <PhaseBadge :phase="MarketPhase.Applications" :intake-mode="IntakeMode.Csv" />
        </template>
        <template #actions>
          <button type="button" class="btn btn--secondary" @click="cardManaged = first.business">
            Manage
          </button>
        </template>
      </SummaryCard>
      <ReadOut label="Opened" :value="cardOpened" />
      <ReadOut label="Manage pressed" :value="cardManaged" />
    </LibraryPanel>
    <LibraryPanel label="A market's row: a missing fact, and no action" class="library-wide">
      <SummaryCard :facts="marketFactsMissing" selectable @select="cardOpened = third.business">
        <template #name>
          <h2 :title="third.business">
            <button type="button" class="summary-card-open">{{ third.business }}</button>
          </h2>
        </template>
        <template #badge>
          <PhaseBadge :phase="MarketPhase.MarketDays" :intake-mode="IntakeMode.Form" />
        </template>
      </SummaryCard>
    </LibraryPanel>
    <LibraryPanel label="An organization's row: not a click target" class="library-wide">
      <SummaryCard :facts="organizationFacts">
        <template #name>
          <h2 :title="second.business">{{ second.business }}</h2>
        </template>
        <template #actions>
          <button type="button" class="btn btn--secondary" @click="cardManaged = second.business">
            Manage
          </button>
        </template>
      </SummaryCard>
    </LibraryPanel>
    <LibraryPanel label="Narrow: the facts go under">
      <SummaryCard :facts="marketFacts" selectable @select="cardOpened = second.business">
        <template #name>
          <h2 :title="second.business">
            <button type="button" class="summary-card-open">{{ second.business }}</button>
          </h2>
        </template>
        <template #badge>
          <PhaseBadge :phase="MarketPhase.Draft" />
        </template>
      </SummaryCard>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="EmailAddress"
    about="Used on: the market's and the organization's history, the review's warnings and reviewer lines"
  >
    <LibraryPanel label="An address">
      <p class="library-text"><EmailAddress :words="first.email" /></p>
    </LibraryPanel>
    <LibraryPanel label="The fixture's longest address, in a narrow column">
      <p class="library-text library-narrow"><EmailAddress :words="longestEmail" /></p>
    </LibraryPanel>
    <LibraryPanel label="Addresses in a sentence">
      <p class="library-text"><EmailAddress :words="sentence" /></p>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="VendorNameButton"
    about="Used on: the Assignments page's seats, Attendance (the door), which gives it the business name; it opens the vendor's drawer"
  >
    <LibraryPanel label="A named vendor">
      <VendorNameButton
        :email="first.email"
        :names="names"
        testid="library-vendor-named"
        @open="opened = vendorHeadline(first.email, names)"
      />
    </LibraryPanel>
    <LibraryPanel label="No name stored: the address leads">
      <VendorNameButton
        :email="second.email"
        :names="unnamed"
        testid="library-vendor-unnamed"
        @open="opened = second.email"
      />
    </LibraryPanel>
    <LibraryPanel label="With a business name">
      <VendorNameButton
        :email="first.email"
        :names="names"
        :business="first.business"
        testid="library-vendor-business"
        @open="opened = vendorHeadline(first.email, names)"
      />
    </LibraryPanel>
    <LibraryPanel label="A long business name: cut where its column ends">
      <div class="library-column">
        <VendorNameButton
          :email="first.email"
          :names="names"
          :business="longBusiness"
          testid="library-vendor-long-business"
          @open="opened = vendorHeadline(first.email, names)"
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="Pressed">
      <ReadOut label="Opened the drawer of" :value="opened" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="RowMenu"
    about="Used on: the vendor drawer's Payments tab, on each line, the app bar's account menu, and the layout page's panels and Floorplan menu"
  >
    <LibraryPanel label="A day's line: what it owes">
      <div class="library-line">
        <span>{{ dayLabel }}</span>
        <RowMenu
          :label="`Change what ${dayLabel} owes`"
          :items="LINE_ITEMS"
          testid="library-line-menu"
          @select="chosenItem = $event"
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="A payment: with a destructive item">
      <div class="library-line">
        <span>A payment</span>
        <RowMenu
          label="Change the payment"
          :items="ENTRY_ITEMS"
          testid="library-entry-menu"
          @select="chosenItem = $event"
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="While a write is out: held, opening nothing">
      <div class="library-line">
        <span>A table type</span>
        <RowMenu
          label="Edit or remove the table type"
          :items="ENTRY_ITEMS"
          testid="library-held-menu"
          held
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="With words on its button: the app bar's account menu">
      <div class="library-line">
        <span>An account</span>
        <RowMenu
          label="Account"
          :items="ACCOUNT_ITEMS"
          testid="library-account-menu"
          @select="chosenItem = $event"
        >
          <template #trigger>organizer@example.com</template>
        </RowMenu>
      </div>
    </LibraryPanel>
    <LibraryPanel label="Choices that stay chosen, opening above: the layout map's Floorplan menu">
      <div class="library-line library-line--foot">
        <span>A map's zoom bar</span>
        <RowMenu
          label="Floorplan"
          :items="viewItems"
          testid="library-view-menu"
          opens="above"
          buttonClass="btn btn--secondary btn--compact"
          @select="chooseView"
        >
          <template #trigger>Floorplan</template>
        </RowMenu>
      </div>
    </LibraryPanel>
    <LibraryPanel label="Chosen">
      <ReadOut label="Chose" :value="chosenItem" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="StepHeader"
    about="Used on: Application form setup and Questions setup (the form tab)"
  >
    <LibraryPanel label="On our page: four steps, live" class="library-wide">
      <StepHeader
        :steps="formPathSteps"
        :current="step"
        label="Application form setup"
        testid="library-steps"
        step-testid="library-step"
        @select="step = $event"
      />
      <ReadOut label="Current step" :value="stepLabel" />
    </LibraryPanel>
    <LibraryPanel label="From a Google Form: three steps, the last current" class="library-wide">
      <StepHeader
        :steps="csvPathSteps"
        current="review"
        label="Questions setup"
        testid="library-csv-steps"
        step-testid="library-csv-step"
      />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="AnswerValue"
    about="Used on: the review card's answers, the vendor drawer, a market's vendor page, the Discord offer"
  >
    <LibraryPanel label="Plain text">
      <p class="library-text"><AnswerValue :value="first.sells" /></p>
    </LibraryPanel>
    <LibraryPanel label="An address in a sentence">
      <p class="library-text">
        <AnswerValue :value="`My work is at ${portfolio}, and at the fair.`" />
      </p>
    </LibraryPanel>
    <LibraryPanel label="Only an address: its own line, a thumb's target on a phone">
      <p class="library-text"><AnswerValue :value="portfolio" /></p>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="SignInMessage"
    about="Used on: Sign in, its password form and its code form"
  >
    <LibraryPanel v-for="item in NOTICES" :key="item.label" :label="item.label">
      <div class="library-stack">
        <p v-if="!item.notice" class="library-quiet">Nothing is drawn: both lines wait, hidden.</p>
        <SignInMessage
          :notice="item.notice"
          testid-prefix="library-sign-in"
          :sending="item.sending"
          @resend="resent++"
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="Send the link again, pressed">
      <ReadOut label="Sent again" :value="times(resent)" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="CodeInput"
    about="Used on: Sign in, its code form; a market's vendor page, its code step"
  >
    <LibraryPanel label="Empty: its placeholder clears on focus">
      <div class="library-stack">
        <label class="field-label" for="library-code-empty">Sign-in code</label>
        <CodeInput id="library-code-empty" v-model="noCode" />
      </div>
    </LibraryPanel>
    <LibraryPanel label="Six digits, centred on the box">
      <div class="library-stack">
        <label class="field-label" for="library-code-filled">Sign-in code</label>
        <CodeInput id="library-code-filled" v-model="typedCode" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="BarLedger"
    about="Used on: the Stats tab's answers, the Assignments page's statistics"
  >
    <LibraryPanel
      label="Rows that lead somewhere, as the Assignments page's lead to its tables: here the applications by status"
    >
      <BarLedger
        class="library-full"
        title="Applications by status"
        :rows="byStatus"
        testid="library-status"
        whole="applications"
        action="Show these applications"
      />
    </LibraryPanel>
    <LibraryPanel label="Empty: nothing counted">
      <BarLedger
        class="library-full"
        :title="question.label"
        :rows="[]"
        testid="library-day"
        whole="those who applied"
      />
    </LibraryPanel>
    <LibraryPanel
      :label="`Read only, with no fold: all ${answerCount} answers to one question`"
      class="library-wide"
    >
      <BarLedger
        class="library-full"
        :title="question.label"
        :rows="byAnswer"
        testid="library-answer"
        whole="applications"
      />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="FileDropZone"
    about="Used on: the import, the start from a Google Form, the floorplan's upload step"
  >
    <LibraryPanel label="Takes a file, with a hint of what it takes">
      <FileDropZone
        class="library-full"
        :accept="FILES_TAKEN"
        label="Drop your CSV here, or choose a file"
        hint="Any form tool or spreadsheet that exports CSV will do."
        testid="library-zone"
        input-testid="library-zone-input"
        @file="taken = $event.name"
      />
    </LibraryPanel>
    <LibraryPanel label="File taken">
      <ReadOut label="Took" :value="taken" />
    </LibraryPanel>
    <LibraryPanel label="No hint">
      <FileDropZone
        class="library-full"
        :accept="FILES_TAKEN"
        label="Drop your CSV here, or choose a file"
        testid="library-zone-bare"
        input-testid="library-zone-bare-input"
      />
    </LibraryPanel>
    <LibraryPanel label="Waiting: reading a file, it takes no other (disabled)">
      <FileDropZone
        class="library-full"
        :accept="FILES_TAKEN"
        label="Drop your CSV here, or choose a file"
        hint="Any form tool or spreadsheet that exports CSV will do."
        busy
        testid="library-zone-busy"
        input-testid="library-zone-busy-input"
      />
    </LibraryPanel>
    <LibraryPanel label="A file over it, held">
      <FileDropZone
        class="library-full"
        data-dragging="true"
        :accept="FILES_TAKEN"
        label="Drop your CSV here, or choose a file"
        hint="Any form tool or spreadsheet that exports CSV will do."
        testid="library-zone-over"
        input-testid="library-zone-over-input"
      />
    </LibraryPanel>
    <LibraryPanel label="Keyboard focus on its hidden input, held">
      <FileDropZone
        class="library-full library-zone-focused"
        :accept="FILES_TAKEN"
        label="Drop your CSV here, or choose a file"
        hint="Any form tool or spreadsheet that exports CSV will do."
        testid="library-zone-focused"
        input-testid="library-zone-focused-input"
      />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="ScrollBox"
    about="Used on: every dialog's scrolling part; the other in-app scrollers move onto it"
  >
    <LibraryPanel label="Down: a shade at each edge with more beyond it">
      <ScrollBox class="library-scroll-down" testid="library-scroll-y">
        <div class="library-scroll-rows">
          <p v-for="applicant in scrolling" :key="applicant.id" class="library-text">
            {{ applicant.name }}
          </p>
        </div>
      </ScrollBox>
    </LibraryPanel>
    <LibraryPanel label="Sideways, named as a region for the keys">
      <ScrollBox
        axis="x"
        class="library-scroll-across"
        testid="library-scroll-x"
        label="Applicants"
      >
        <p class="library-scroll-line">
          <span v-for="applicant in scrolling" :key="applicant.id">{{ applicant.name }}</span>
        </p>
      </ScrollBox>
    </LibraryPanel>
    <LibraryPanel label="Both ways">
      <ScrollBox axis="both" class="library-scroll-down" testid="library-scroll-both">
        <p v-for="applicant in scrolling" :key="applicant.id" class="library-scroll-line">
          <span v-for="other in scrolling" :key="other.id">{{ other.name }}</span>
        </p>
      </ScrollBox>
    </LibraryPanel>
    <LibraryPanel label="On the bar's ground, as the market bar's tabs">
      <ScrollBox
        axis="x"
        tone="bar"
        class="library-scroll-across library-scroll-bar"
        testid="library-scroll-bar"
        label="Applicants, on the bar's ground"
      >
        <p class="library-scroll-line">
          <span v-for="applicant in scrolling" :key="applicant.id">{{ applicant.name }}</span>
        </p>
      </ScrollBox>
    </LibraryPanel>
    <LibraryPanel label="With controls inside: the controls take the keys, so no stop of its own">
      <ScrollBox class="library-scroll-down" testid="library-scroll-controls">
        <div class="library-scroll-rows">
          <button
            v-for="applicant in scrolling"
            :key="applicant.id"
            type="button"
            class="btn btn--secondary"
          >
            {{ applicant.name }}
          </button>
        </div>
      </ScrollBox>
    </LibraryPanel>
    <LibraryPanel label="A list that has shrunk: no shade, no stop">
      <ScrollBox class="library-scroll-down" testid="library-scroll-shrinking">
        <div class="library-scroll-rows">
          <p v-for="applicant in shrinking" :key="applicant.id" class="library-text">
            {{ applicant.name }}
          </p>
        </div>
      </ScrollBox>
      <button
        type="button"
        class="btn btn--secondary"
        :disabled="shrinkingCount === 2"
        @click="shrinkingCount = 2"
      >
        Shrink it to two
      </button>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="ListFreshness"
    about="Used on: Applications (all and one by one), Attendance"
  >
    <LibraryPanel label="Never read: Refresh alone">
      <ListFreshness
        testid="library-freshness-never"
        :readAt="null"
        :refreshing="false"
        failed=""
        @refresh="refreshes++"
      />
    </LibraryPanel>
    <LibraryPanel label="Just read">
      <ListFreshness
        testid="library-freshness-now"
        :readAt="OPENED_AT"
        :refreshing="false"
        failed=""
        @refresh="refreshes++"
      />
    </LibraryPanel>
    <LibraryPanel label="Read minutes ago, ageing on screen">
      <ListFreshness
        testid="library-freshness-minutes"
        :readAt="FIVE_MINUTES_BEFORE"
        :refreshing="false"
        failed=""
        @refresh="refreshes++"
      />
    </LibraryPanel>
    <LibraryPanel label="Refreshing (disabled)">
      <ListFreshness
        testid="library-freshness-refreshing"
        :readAt="FIVE_MINUTES_BEFORE"
        :refreshing="true"
        failed=""
      />
    </LibraryPanel>
    <LibraryPanel label="Failed: the rows stay, and are old">
      <ListFreshness
        testid="library-freshness-failed"
        :readAt="FIVE_MINUTES_BEFORE"
        :refreshing="false"
        :failed="COULD_NOT_UPDATE"
        @refresh="refreshes++"
      />
    </LibraryPanel>
    <LibraryPanel label="Refresh, pressed">
      <ReadOut label="Asked to read again" :value="times(refreshes)" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="InvitationsWaiting"
    about="Used on: Manage market (in Users with access), Manage organization (a section of its own)"
  >
    <LibraryPanel label="A market's: Withdraw on every role the reader may give">
      <div class="library-stack">
        <InvitationsWaiting
          :waiting="marketInvitations"
          kind="market"
          :mayWithdraw="anAdminMayWithdraw"
          :open="true"
          testid="library-market"
        />
      </div>
      <ReadOut label="Withdrawn" :value="times(marketWithdrawals.count)" />
    </LibraryPanel>
    <LibraryPanel label="An organization's 60, paged and found; an admin withdraws members only">
      <div class="library-stack">
        <InvitationsWaiting
          :waiting="organizationInvitations"
          kind="organization"
          :mayWithdraw="anAdminWithdrawsMembers"
          :open="true"
          testid="library-organization"
        />
      </div>
      <ReadOut label="Withdrawn" :value="times(organizationWithdrawals.count)" />
    </LibraryPanel>
    <LibraryPanel label="Failed: the read, with Try again in the list's place">
      <div class="library-stack">
        <InvitationsWaiting
          :waiting="failedInvitations"
          kind="market"
          :mayWithdraw="anAdminMayWithdraw"
          :open="true"
          testid="library-failed"
        />
      </div>
      <ReadOut label="Asked to read" :value="times(readTries)" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="InvitationSent"
    about="Used on: Manage market (Invite someone), Manage organization (Invite admin, Invite member)"
  >
    <LibraryPanel label="Sent">
      <InvitationSent :sent="{ address: invitee, emailed: true }" testid="library-sent" />
    </LibraryPanel>
    <LibraryPanel label="Sent, but its email could not be: a warning">
      <InvitationSent :sent="{ address: invitee, emailed: false }" testid="library-not-emailed" />
    </LibraryPanel>
    <LibraryPanel label="Empty: nothing sent yet">
      <InvitationSent :sent="null" testid="library-nothing-sent" />
      <p class="library-quiet">Nothing is drawn, and the region stays for a screen reader.</p>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="NewerNote"
    about="Used on: the notes block (Applications one by one, the vendor drawer, Attendance) and Needs a follow-up"
  >
    <LibraryPanel v-for="shown in NEWER_NOTES" :key="shown.id" :label="shown.label">
      <div class="library-stack">
        <NewerNote
          :newer="shown.newer"
          :saving="shown.saving"
          :waitsId="`${shown.id}-waits`"
          :testid="shown.id"
          @keep="newerChoice = 'Keep my words'"
          @take="newerChoice = 'Use theirs'"
        />
      </div>
    </LibraryPanel>
    <LibraryPanel label="A choice, pressed">
      <ReadOut label="Chose" :value="newerChoice" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="MoveButtons"
    about="Used on: the form builder's question cards and the export dialog's chosen columns"
  >
    <LibraryPanel v-for="place in MOVE_PLACES" :key="place.id" :label="place.label">
      <MoveButtons
        item-label="Booth size"
        :first="place.first"
        :last="place.last"
        :up-testid="`${place.id}-up`"
        :down-testid="`${place.id}-down`"
        @move="(by) => (moveChoice = by < 0 ? 'Move up' : 'Move down')"
      />
    </LibraryPanel>
    <LibraryPanel label="A move, pressed">
      <ReadOut label="Moved" :value="moveChoice" />
    </LibraryPanel>
  </LibrarySection>

  <ChoicesForYou>
    <li>
      <code>ReadFailed</code> and <code>SignInMessage</code> each draw a red line of their own: keep
      both, or make one "a line that went wrong" component the sign-in forms use too?
    </li>
    <li>
      <code>VendorNameButton</code> and <code>AnswerValue</code>'s links each draw the link ink and
      underline themselves: fold them into the primitives' <code>.link-alone</code>, or keep them?
    </li>
    <li>
      <code>StepHeader</code>'s step is a 32px target: give it a thumb's 44px, or keep the form tab
      a desk screen?
    </li>
    <li>
      <code>PhaseBadge</code> uses three tones for six phases: keep that, or give each phase its own
      tone?
    </li>
    <li>
      <code>SummaryCard</code>'s row, the organizations' role badge and the market's
      <code>PhaseBadge</code> sit in one slot: merge the role badge onto <code>.chip</code> too?
    </li>
  </ChoicesForYou>
</template>

<style scoped>
.library-wide {
  grid-column: 1 / -1;
}

.library-full {
  width: 100%;
}

.library-zone-focused {
  box-shadow: var(--focus-halo);
}

.library-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.library-narrow {
  width: 8rem;
}

.library-column {
  display: flex;
  width: 14rem;
}

.library-stack {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.library-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  width: 100%;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.library-line--foot {
  align-items: flex-end;
  min-height: 10rem;
}

.library-scroll-down {
  width: 100%;
  height: 8rem;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  overflow: hidden;
}

.library-scroll-across {
  width: 100%;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  overflow: hidden;
}

.library-scroll-bar {
  background: var(--bar-fill);
  color: var(--bar-ink-quiet);
}

.library-scroll-rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
}

.library-scroll-line {
  display: flex;
  gap: var(--space-4);
  margin: 0;
  padding: var(--space-2) var(--space-3);
  font-size: var(--text-sm);
  white-space: nowrap;
}

.library-quiet {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
