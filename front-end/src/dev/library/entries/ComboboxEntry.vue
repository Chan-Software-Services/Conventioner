<script setup lang="ts">
import { computed, ref } from 'vue';
import ChoiceField, { COMBOBOX_PAST } from '@/components/ChoiceField.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import ValueFixes from '@/components/ValueFixes.vue';
import { IGNORE_VALUE } from '@/utils/valueFixes';
import LibrarySection from '../parts/LibrarySection.vue';
import LibraryPanel from '../parts/LibraryPanel.vue';
import ReadOut from '../parts/ReadOut.vue';
import { fixture } from '../fixture';

const { people, question, reviewers, valuesToFix, export: offered } = fixture;

const CAP = 50;
const GROUPED_CAP = 20;

const holds = (text: string, words: string) => text.toLowerCase().includes(words.toLowerCase());
const findsByLabel = (option: PickerOption, words: string) => holds(option.label, words);
const findsPerson = (option: PickerOption, words: string) =>
  holds(option.label, words) || holds(option.detail ?? '', words);

const personGroups: PickerGroup[] = [
  {
    options: people.map((person) => ({
      value: person.email,
      label: person.name,
      detail: person.email,
    })),
  },
];
const nameOf = (email: string) => people.find((person) => person.email === email)?.name ?? '';

const proposedOwner = ref('');

const optionGroups: PickerGroup[] = [
  { options: question.options.map(({ label }) => ({ value: label, label })) },
];
const answer = ref('');

const columnGroups: PickerGroup[] = offered.groups.map((group) => ({
  label: group.label,
  options: offered.columns
    .filter((column) => column.group === group.id)
    .map((column) => ({ value: column.id, label: column.label })),
}));
const column = ref('');
const columnLabel = computed(
  () => offered.columns.find(({ id }) => id === column.value)?.label ?? '',
);

const assigneeGroups: PickerGroup[] = [
  {
    options: [
      { value: 'me', label: 'Me' },
      { value: 'anyone', label: 'Anyone' },
    ],
  },
  {
    label: 'Reviewers',
    options: reviewers.map((id) => {
      const { email } = people.find((candidate) => candidate.id === id)!;
      return { value: email, label: email, address: true };
    }),
  },
];
const assignee = ref('');
const assigneeLabel = computed(
  () => assigneeGroups[0]!.options.find(({ value }) => value === assignee.value)?.label ?? '',
);

const pastTheCap = ref(people[120]!.email);

const heldChoice = ref(people[0]!.email);
const overChoice = ref(people[0]!.email);

const nobody = ref('');

const reviewerAddresses = reviewers.map((id) => people.find((person) => person.id === id)!.email);
const allAddresses = people.map((person) => person.email);
const proposedReviewers = ref([...reviewerAddresses]);
const accountGroups: PickerGroup[] = [
  { options: allAddresses.map((email) => ({ value: email, label: email, address: true })) },
];

const rejected = ref<string[]>([]);

const pastTheCapSeveral = ref([people[120]!.email, people[140]!.email]);

const withMeGroups: PickerGroup[] = [
  {
    options: allAddresses.slice(0, 10).map((email) => ({
      value: email,
      label: email,
      address: true,
      ...(email === allAddresses[0] ? { detail: 'You', chip: `${email} (you)` } : {}),
    })),
  },
];
const withMe = ref([allAddresses[0]!, allAddresses[1]!]);

const notOfferedGroups: PickerGroup[] = [{ options: personGroups[0]!.options.slice(0, 10) }];
const notOffered = ref([people[0]!.email, people[149]!.email]);

const longestAnswers = [...question.options]
  .map(({ label }) => label)
  .sort((a, b) => b.length - a.length)
  .slice(0, 3);
const longAnswers = ref([...longestAnswers]);

const IGNORE_LABEL = 'Ignore this value';
const fixLeads: PickerOption[] = [{ value: IGNORE_VALUE, label: IGNORE_LABEL }];
const offeredAnswers = question.options.map(({ label }) => label);

const fixesOf = (count: number) => [
  { target: question.label, value: valuesToFix[0]!, offered: offeredAnswers.slice(0, count) },
];
const selectFixes = fixesOf(COMBOBOX_PAST);
const fieldFixes = fixesOf(COMBOBOX_PAST + 1);
const selectFix = ref('');
const fieldFix = ref('');

const WAITING_FIXES = 7;
const FIRST_DECIDED = 6;
const waitingFixes = valuesToFix.slice(0, WAITING_FIXES);
const decidedFixes = valuesToFix.slice(WAITING_FIXES);
const allFixes = ref(false);
const shownFixes = computed(() => [
  ...waitingFixes,
  ...(allFixes.value ? decidedFixes : decidedFixes.slice(0, FIRST_DECIDED)),
]);
const fixes = ref<Record<string, string>>(
  Object.fromEntries(decidedFixes.map((value) => [value, IGNORE_VALUE])),
);
const fixedCount = computed(() => waitingFixes.filter((value) => fixes.value[value]).length);
function fixReadOut(fix: string | undefined): string {
  if (!fix) return '';
  return fix === IGNORE_VALUE ? IGNORE_LABEL : fix;
}

const NOWHERE_TO_GO = 'nowhere';
const targetGroups: PickerGroup[] = [
  {
    label: 'Ignore',
    options: [
      { value: '', label: 'Ignore this column' },
      { value: NOWHERE_TO_GO, label: 'This column has nowhere to go…' },
    ],
  },
  {
    label: 'Essential',
    options: [
      {
        value: 'email',
        label: 'Applicant email *',
        detail: 'Mapped from "Email Address"',
        disabled: true,
      },
      { value: 'submitted', label: 'Submitted at' },
      { value: 'name', label: 'Full name *' },
      { value: 'preferred', label: 'Preferred name' },
      { value: 'dates', label: 'Which days can you come? *' },
      { value: 'tiers', label: 'Which table tiers would you accept? *' },
      { value: 'table', label: 'Would you like a half table or a full table? *' },
    ],
  },
  {
    label: 'Your questions',
    options: [
      { value: 'sheet', label: 'From your sheet (your own notes)' },
      { value: 'business', label: 'Business name' },
      {
        value: 'made',
        label: question.label,
      },
      {
        value: 'confirm',
        label:
          "I confirm that everything I sell at the fair is designed and made by me, and that I have the right to sell it. If a piece uses someone else's pattern, I will say so in my comments.",
        detail: 'Mapped from "I certify that I designed and made the work I will sell"',
        disabled: true,
      },
    ],
  },
];
const mapsTo = ref('');

const heldRole = ref(question.options[0]!.label);
const roleOptions = computed<PickerGroup[]>(() => [
  { options: question.options.map(({ label }) => ({ value: label, label })) },
]);

const ALL_OTHERS_LABEL = '<All others>';
const ranked = ref<string[]>([]);
const rankOptions = computed<PickerGroup[]>(() => [
  {
    options: [ALL_OTHERS_LABEL, ...question.options.map(({ label }) => label)]
      .filter((label) => !ranked.value.includes(label))
      .map((label) => ({ value: label, label })),
  },
]);

const newAnswer = ref('');
const keptAnswer = ref('Hand-poured soap');
const firstAnswer = ref('');
const typedAnswers = ref<string[]>([]);
const writtenAnswer = ref('');
</script>

<template>
  <LibrarySection
    title="One choice from many"
    about="One choice serves C2, C6, C7, C8, C9, C12, C13 and C14, each on its screen."
  >
    <LibraryPanel :label="`Found by name or address, capped at ${CAP} (C7's shape)`">
      <div class="library-demo">
        <SearchPicker
          v-model="proposedOwner"
          :groups="personGroups"
          :finds="findsPerson"
          :cap="CAP"
          label="Who will follow up"
          placeholder="Type a name or address…"
          testid="library-c7"
        />
        <ReadOut label="Chosen" :value="nameOf(proposedOwner)" />
      </div>
    </LibraryPanel>

    <LibraryPanel :label="`${question.options.length} options, capped at ${CAP} (C13's shape)`">
      <div class="library-demo">
        <SearchPicker
          v-model="answer"
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          :label="question.label"
          placeholder="Type to find an answer…"
          none-word="Nothing"
          testid="library-options"
        />
        <ReadOut label="Chosen" :value="answer" />
      </div>
    </LibraryPanel>

    <LibraryPanel :label="`Grouped, capped at ${GROUPED_CAP} across the groups (C2's shape)`">
      <div class="library-demo">
        <SearchPicker
          v-model="column"
          :groups="columnGroups"
          :finds="findsByLabel"
          :cap="GROUPED_CAP"
          label="Maps to"
          placeholder="Type to find a column…"
          none-word="Nothing"
          testid="library-grouped"
        />
        <ReadOut label="Chosen" :value="columnLabel" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="Under the cap: no line (C6's shape)">
      <div class="library-demo">
        <SearchPicker
          v-model="assignee"
          :groups="assigneeGroups"
          :finds="findsByLabel"
          :cap="CAP"
          label="Assigned to"
          placeholder="Type an address…"
          testid="library-under-cap"
        />
        <ReadOut label="Chosen" :value="assigneeLabel" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="A choice past the cap: drawn first, Enter keeps it">
      <div class="library-demo">
        <SearchPicker
          v-model="pastTheCap"
          :groups="personGroups"
          :finds="findsPerson"
          :cap="CAP"
          label="Who will follow up"
          testid="library-past-cap"
        />
        <ReadOut label="Chosen" :value="nameOf(pastTheCap)" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="A choice that holds: words only search, for a filter or a card">
      <div class="library-demo">
        <SearchPicker
          v-model="heldChoice"
          holds-choice
          :groups="personGroups"
          :finds="findsPerson"
          :cap="CAP"
          label="Who will follow up"
          testid="library-holds"
        />
        <ReadOut label="Chosen" :value="nameOf(heldChoice)" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="A list over what follows: for a filter beside others">
      <div class="library-demo">
        <SearchPicker
          v-model="overChoice"
          holds-choice
          list-over
          :groups="personGroups"
          :finds="findsPerson"
          :cap="CAP"
          label="Who"
          testid="library-list-over"
        />
        <ReadOut label="Chosen" :value="nameOf(overChoice)" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="No choices at all: the list never opens">
      <div class="library-demo">
        <SearchPicker
          v-model="nobody"
          :groups="[]"
          :finds="findsPerson"
          :cap="CAP"
          label="Who will follow up"
          placeholder="Nobody to choose yet"
          testid="library-no-choices"
        />
        <ReadOut label="Chosen" :value="nobody" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="Several choices, as chips"
    about="Several choices serve C5, C10, C11 and C12. C5 is on its screen, and so is C10 past 12 answers; C11 is the export dialog's own, a checkbox per column today; and C12 takes one choice at a time, ranked as it is added."
  >
    <LibraryPanel
      :label="`C5: the reviewers among ${people.length}, as Choose reviewers draws them`"
    >
      <div class="library-demo">
        <SearchPicker
          v-model="proposedReviewers"
          multiple
          :groups="accountGroups"
          :finds="findsByLabel"
          :cap="CAP"
          label="Reviewers"
          placeholder="Type an address…"
          testid="library-c5"
        />
        <ReadOut label="Chosen" :value="proposedReviewers" />
      </div>
    </LibraryPanel>

    <LibraryPanel
      :label="`${question.options.length} answers, capped at ${CAP}, none chosen yet (C10's shape)`"
    >
      <div class="library-demo">
        <SearchPicker
          v-model="rejected"
          multiple
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          :label="`Reject when “${question.label}” is`"
          placeholder="Type to find an answer…"
          none-word="Nothing"
          testid="library-c10"
        />
        <ReadOut label="Chosen" :value="rejected" />
      </div>
    </LibraryPanel>

    <LibraryPanel
      label="Choices past the cap: drawn first, so every choice opens ticked at the top"
    >
      <div class="library-demo">
        <SearchPicker
          v-model="pastTheCapSeveral"
          multiple
          :groups="accountGroups"
          :finds="findsByLabel"
          :cap="CAP"
          label="Reviewers"
          placeholder="Type an address…"
          testid="library-several-past-cap"
        />
        <ReadOut label="Chosen" :value="pastTheCapSeveral" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="A chip's own words: the reader's address reads (you)">
      <div class="library-demo">
        <SearchPicker
          v-model="withMe"
          multiple
          :groups="withMeGroups"
          :finds="findsByLabel"
          label="Reviewers"
          placeholder="Type an address…"
          testid="library-chip-words"
        />
        <ReadOut label="Chosen" :value="withMe" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="Disabled: nothing is taken while the choice is being saved">
      <div class="library-demo">
        <SearchPicker
          :model-value="withMe"
          multiple
          disabled
          :groups="withMeGroups"
          :finds="findsByLabel"
          label="Reviewers"
          placeholder="Type an address…"
          testid="library-disabled"
        />
      </div>
    </LibraryPanel>

    <LibraryPanel label="A choice no longer offered: its chip is its address">
      <div class="library-demo">
        <SearchPicker
          v-model="notOffered"
          multiple
          :groups="notOfferedGroups"
          :finds="findsPerson"
          label="Reviewers"
          placeholder="Type a name or address…"
          testid="library-not-offered"
        />
        <ReadOut label="Chosen" :value="notOffered" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="The longest answers: a chip's words wrap inside it">
      <div class="library-demo">
        <SearchPicker
          v-model="longAnswers"
          multiple
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          :label="question.label"
          placeholder="Type to find an answer…"
          none-word="Nothing"
          testid="library-long-chips"
        />
        <ReadOut label="Chosen" :value="longAnswers" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="A select or a field, by how many choices"
    about="ChoiceField is one choice from a set that can grow: a native select at 12 choices or fewer, a capped field past that, its list over the rows below. C1, the import's value fixes, takes it: a fix must name an answer the question offers, so words not chosen clear."
  >
    <LibraryPanel :label="`${COMBOBOX_PAST} answers: a select (C1)`">
      <div class="library-demo" data-testid="library-c1-select">
        <ValueFixes
          :entries="selectFixes"
          :resolution-for="() => selectFix"
          testid="library-c1-select"
          @resolve="(_target, _value, choice) => (selectFix = choice)"
        />
        <ReadOut label="Fix" :value="fixReadOut(selectFix)" />
      </div>
    </LibraryPanel>

    <LibraryPanel :label="`${COMBOBOX_PAST + 1} answers: a field (C1)`">
      <div class="library-demo" data-testid="library-c1-field">
        <ValueFixes
          :entries="fieldFixes"
          :resolution-for="() => fieldFix"
          testid="library-c1-field"
          @resolve="(_target, _value, choice) => (fieldFix = choice)"
        />
        <ReadOut label="Fix" :value="fixReadOut(fieldFix)" />
      </div>
    </LibraryPanel>

    <LibraryPanel :label="`C1 among ${question.options.length} answers, every waiting value shown`">
      <div class="library-fixes">
        <template v-for="(value, at) in shownFixes" :key="value">
          <p v-if="at === 0" class="library-fixes-heading" data-testid="library-c1-waiting">
            {{ waitingFixes.length }} values still waiting
          </p>
          <p
            v-if="at === waitingFixes.length"
            class="library-fixes-heading"
            data-testid="library-c1-decided"
          >
            {{ decidedFixes.length }} values already decided
          </p>
          <div
            class="library-demo"
            role="group"
            :aria-labelledby="`library-c1-value-${at}`"
            data-testid="library-c1-value"
          >
            <code :id="`library-c1-value-${at}`" class="library-fix-value">{{ value }}</code>
            <ChoiceField
              :model-value="fixes[value] ?? ''"
              :groups="optionGroups"
              :leads="fixLeads"
              :label="`What ${value} means`"
              :name="`library-c1-fix-${at}`"
              :testid="`library-c1-fix-${at}`"
              placeholder="Choose…"
              hide-label
              writes
              @update:model-value="fixes[value] = $event"
            />
            <ReadOut label="Fix" :value="fixReadOut(fixes[value])" />
          </div>
        </template>
        <div class="library-fixes-foot">
          <button
            type="button"
            class="btn btn--compact btn--secondary"
            data-testid="library-c1-show-all"
            @click="allFixes = !allFixes"
          >
            {{ allFixes ? 'Show fewer' : `Show all ${decidedFixes.length}` }}
          </button>
          <div data-testid="library-c1-fixed">
            <ReadOut label="Fixed" :value="`${fixedCount} of ${waitingFixes.length}`" />
          </div>
        </div>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="A target another column holds"
    about='C2, the import&apos;s "Maps to": a ChoiceField under Ignore, Essential and Your questions, the ways out first, so the cap never hides them. A choice another column holds stays in the list and is found by words, muted, saying which column; neither a press nor the keys take it.'
  >
    <LibraryPanel label="C2, two questions taken">
      <div class="library-demo">
        <ChoiceField
          v-model="mapsTo"
          :groups="targetGroups"
          label="What Business Twitter maps to"
          testid="library-c2"
          hide-label
          writes
        />
        <ReadOut label="Maps to" :value="mapsTo || 'Ignored'" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="A choice that adds"
    about='C12, a rule&apos;s "Add an answer", and C14, "Add from your file": each choice leaves the list for what it adds to, and the field empties with the focus still in it, ready for the next. It counts the whole set, so it stays one control as the set shrinks, and "<All others>" comes first, so the cap never hides it.'
  >
    <LibraryPanel :label="`C12, ranking among ${question.options.length} answers`">
      <div class="library-demo">
        <ChoiceField
          model-value=""
          :groups="rankOptions"
          label="Rule 1: add an answer"
          placeholder="Add an answer"
          testid="library-c12"
          :whole-count="question.options.length + 1"
          adds
          hide-label
          @update:model-value="ranked.push($event)"
        />
        <ReadOut label="Ranked" :value="ranked.join(', ')" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="A choice that may go back to none"
    about="C13, the Discord card's &quot;Role to give&quot;: while a choice holds, the first row lets it go, as a select's empty row does. With none held, the row is not drawn."
  >
    <LibraryPanel :label="`C13, among ${question.options.length} roles`">
      <div class="library-demo">
        <ChoiceField
          v-model="heldRole"
          :groups="roleOptions"
          label="Role to give"
          placeholder="Choose a role"
          testid="library-c13-none"
          none-row="No role"
          writes
        />
        <ReadOut label="Holds" :value="heldRole || 'No role'" />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="Typed text kept"
    about="Typed text serves C3 and F08: a question's options, where a new answer is never lost."
  >
    <LibraryPanel label="A new answer, kept as typed (C3's shape)">
      <div class="library-demo">
        <SearchPicker
          v-model="newAnswer"
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          accepts-typed
          label="Option 1"
          placeholder="Type an answer…"
          none-word="Nothing"
          testid="library-c3"
        />
        <ReadOut label="Answer" :value="newAnswer" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="An answer kept: Enter keeps it">
      <div class="library-demo">
        <SearchPicker
          v-model="keptAnswer"
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          accepts-typed
          label="Option 1"
          none-word="Nothing"
          testid="library-typed-kept"
        />
        <ReadOut label="Answer" :value="keptAnswer" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="No options yet: the list opens for words">
      <div class="library-demo">
        <SearchPicker
          v-model="firstAnswer"
          :groups="[]"
          :finds="findsByLabel"
          accepts-typed
          label="Option 1"
          placeholder="Type an answer…"
          none-word="Nothing"
          testid="library-typed-first"
        />
        <ReadOut label="Answer" :value="firstAnswer" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="The words are the value: written as typed, kept on leaving, no cap">
      <div class="library-demo">
        <SearchPicker
          v-model="writtenAnswer"
          :groups="optionGroups"
          :finds="findsByLabel"
          accepts-typed
          words-are-value
          label="Option 1"
          placeholder="Option 1"
          none-word="Nothing"
          testid="library-words-value"
        />
        <ReadOut label="Answer" :value="writtenAnswer" />
      </div>
    </LibraryPanel>

    <LibraryPanel label="Several: a typed answer is a chip of its own">
      <div class="library-demo">
        <SearchPicker
          v-model="typedAnswers"
          multiple
          :groups="optionGroups"
          :finds="findsByLabel"
          :cap="CAP"
          accepts-typed
          :label="question.label"
          placeholder="Type an answer…"
          none-word="Nothing"
          testid="library-typed-chips"
        />
        <ReadOut label="Chosen" :value="typedAnswers" />
      </div>
    </LibraryPanel>
  </LibrarySection>
</template>

<style scoped>
.library-demo {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
  min-width: 0;
}

.library-fixes {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  min-width: 0;
}

.library-fix-value {
  align-self: flex-start;
  overflow-wrap: anywhere;
  padding: var(--space-hairline) var(--space-1);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
  font-size: var(--text-xs);
}

.library-fixes-heading {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
}

.library-fixes-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}
</style>
