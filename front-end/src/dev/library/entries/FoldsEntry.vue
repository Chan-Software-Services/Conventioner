<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import BarLedger from '@/components/BarLedger.vue';
import RowGroup from '@/components/RowGroup.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { ledgerRows } from '@/utils/barLedger';
import { useGroupFolds } from '@/utils/useGroupFolds';
import { getFormattedDate } from '@/utils/utils';
import type { VendorNames } from '@/utils/vendorIdentity';
import ChoicesForYou from '../parts/ChoicesForYou.vue';
import LibraryPanel from '../parts/LibraryPanel.vue';
import LibrarySection from '../parts/LibrarySection.vue';
import ReadOut from '../parts/ReadOut.vue';
import SeatRow from '../parts/SeatRow.vue';
import TodayAndProposed from '../parts/TodayAndProposed.vue';
import { fixture, type LibraryFixture } from '../fixture';
import { LIBRARY_PATH } from '../catalog';

const { applications, question, seats } = fixture;

const BARS_SHOWN = 10;
const TABLES_SHOWN = 20;

const counted = question.options.map(({ label, count }) => ({ label, value: label, count }));
const answers = ledgerRows(counted, applications.length);
const answersByLabel = [...answers].sort((a, b) => a.label.localeCompare(b.label));
const answersThatLead = ledgerRows(
  counted.slice(0, 4).map((row) => ({
    ...row,
    to: { path: `${LIBRARY_PATH}/folds`, query: { answer: row.value } },
  })),
  applications.length,
);
const route = useRoute();
const answerLedTo = computed(() =>
  typeof route.query.answer === 'string' ? route.query.answer : null,
);

type Seat = LibraryFixture['seats'][number];

const emailOf = new Map(applications.map(({ id, email }) => [id, email]));
const names: VendorNames = Object.fromEntries(
  applications.map(({ email, name }) => [email.toLowerCase(), name]),
);
const seatEmail = (seat: Seat) => emailOf.get(seat.application)!;
const seatCode = (seat: Seat) => `${seat.section} ${seat.table}`;
const seatKey = (seat: Seat) => `${seat.date}-${seat.section}-${seat.table}`;
const sectionTestid = (date: string, section: string) =>
  `library-l7-${date}-${section.split(' ')[0]!.toLowerCase()}`;

const dates = [...new Set(seats.map((seat) => seat.date))].map((date) => {
  const onDate = seats.filter((seat) => seat.date === date);
  return {
    date,
    label: getFormattedDate(date),
    count: onDate.length,
    sections: [...new Set(onDate.map((seat) => seat.section))].map((section) => ({
      section,
      seats: onDate.filter((seat) => seat.section === section),
    })),
  };
});
const firstSection = dates[0]!.sections[0]!;

const sectionKey = (date: string, section: string) => `${date}|${section}`;
const {
  allUnfolded: allSectionsUnfolded,
  isUnfolded: isSectionUnfolded,
  rows: tablesOnThePage,
  setUnfolded: setSectionUnfolded,
  toggleAll: toggleAllSections,
} = useGroupFolds(
  () =>
    dates.flatMap(({ date, sections }) =>
      sections.map(({ section, seats: sectionSeats }) => ({
        key: sectionKey(date, section),
        rows: sectionSeats.length,
      })),
    ),
  TABLES_SHOWN,
);

const longName = question.options
  .map(({ label }) => label)
  .sort((a, b) => b.length - a.length)
  .slice(0, 3)
  .join(', ');

const groupStates = [
  {
    id: 'under',
    label: `Under the fold: ${TABLES_SHOWN - 8} tables, no button`,
    heading: firstSection.section,
    items: firstSection.seats.slice(0, TABLES_SHOWN - 8),
    fold: TABLES_SHOWN,
  },
  {
    id: 'at',
    label: `At the fold: ${TABLES_SHOWN} tables, no button`,
    heading: firstSection.section,
    items: firstSection.seats.slice(0, TABLES_SHOWN),
    fold: TABLES_SHOWN,
  },
  {
    id: 'past',
    label: `One past: ${TABLES_SHOWN + 1} tables`,
    heading: firstSection.section,
    items: firstSection.seats.slice(0, TABLES_SHOWN + 1),
    fold: TABLES_SHOWN,
  },
  {
    id: 'five',
    label: 'Folded past 5',
    heading: firstSection.section,
    items: firstSection.seats,
    fold: 5,
  },
  {
    id: 'long',
    label: 'A heading longer than the line: its button wraps',
    heading: longName,
    items: firstSection.seats,
    fold: 2,
  },
];
</script>

<template>
  <LibrarySection
    title="L11: An answer's bars, on the Stats tab"
    :about="`One bar per answer the question offers, ${answers.length} here, so one question fills the tab. The fold keeps the ${BARS_SHOWN} most chosen and says how many are left. The fixture keeps the answers most chosen first; a real question's come in the form's order.`"
  >
    <TodayAndProposed
      :today="`Today: every bar, all ${answers.length}, in a box here so this page goes on; on the tab they run its whole length`"
      :proposed="`Proposed: the first ${BARS_SHOWN} by count, the rest unfolding in place`"
    >
      <template #today>
        <ScrollBox class="library-today-box" label="Today's bars" testid="library-l11-today-box">
          <BarLedger
            :title="question.label"
            :rows="answers"
            testid="library-l11-today"
            whole="applicants"
          />
        </ScrollBox>
      </template>
      <template #proposed>
        <BarLedger
          :title="question.label"
          :rows="answers"
          testid="library-l11"
          whole="applicants"
          :fold="BARS_SHOWN"
        />
      </template>
    </TodayAndProposed>

    <LibraryPanel :label="`Under the fold: ${BARS_SHOWN - 2} answers, no button`">
      <BarLedger
        class="library-full"
        title="A short question"
        :rows="answers.slice(0, BARS_SHOWN - 2)"
        testid="library-bars-under"
        whole="applicants"
        :fold="BARS_SHOWN"
      />
    </LibraryPanel>
    <LibraryPanel :label="`At the fold: ${BARS_SHOWN} answers, no button`">
      <BarLedger
        class="library-full"
        title="A question of just this many"
        :rows="answers.slice(0, BARS_SHOWN)"
        testid="library-bars-at"
        whole="applicants"
        :fold="BARS_SHOWN"
      />
    </LibraryPanel>
    <LibraryPanel :label="`One past: ${BARS_SHOWN + 1} answers`">
      <BarLedger
        class="library-full"
        title="One left to fold"
        :rows="answers.slice(0, BARS_SHOWN + 1)"
        testid="library-bars-past"
        whole="applicants"
        :fold="BARS_SHOWN"
      />
    </LibraryPanel>
    <LibraryPanel label="Given out of order: still the most chosen first">
      <BarLedger
        class="library-full"
        :title="question.label"
        :rows="answersByLabel"
        testid="library-bars-order"
        whole="applicants"
        :fold="BARS_SHOWN"
      />
    </LibraryPanel>
    <LibraryPanel label="Rows that lead somewhere, folded past 2">
      <BarLedger
        class="library-full"
        :title="question.label"
        :rows="answersThatLead"
        testid="library-bars-links"
        whole="applicants"
        action="Show these applications"
        :fold="2"
      />
      <ReadOut label="Led to" :value="answerLedTo" />
    </LibraryPanel>
    <LibraryPanel label="Folded past 5">
      <BarLedger
        class="library-full"
        :title="question.label"
        :rows="answers"
        testid="library-bars-five"
        whole="applicants"
        :fold="5"
      />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="L7: The tables, on the Assignments page"
    :about="`The groups stay, ${seats.length} tables over these ${dates.length} dates, and each section keeps its first ${TABLES_SHOWN}, with one button above them to unfold the page. Change and a name only read out here, under the row pressed.`"
  >
    <LibraryPanel label="One button for the page, above the groups" class="library-wide">
      <button
        type="button"
        class="btn btn--secondary"
        data-testid="library-l7-show-all"
        @click="toggleAllSections"
      >
        {{ allSectionsUnfolded ? 'Show fewer' : `Show all ${tablesOnThePage} tables` }}
      </button>
    </LibraryPanel>
    <LibraryPanel
      v-for="group in dates"
      :key="group.date"
      :label="`${group.label}: ${group.count} tables`"
      class="library-wide"
    >
      <div class="library-sections">
        <RowGroup
          v-for="{ section, seats: sectionSeats } in group.sections"
          :key="section"
          :heading="section"
          :items="sectionSeats"
          :itemKey="seatKey"
          :level="4"
          :fold="TABLES_SHOWN"
          :testid="sectionTestid(group.date, section)"
          :unfolded="isSectionUnfolded(sectionKey(group.date, section))"
          @update:unfolded="setSectionUnfolded(sectionKey(group.date, section), $event)"
        >
          <template #row="{ item }">
            <SeatRow :code="seatCode(item)" :email="seatEmail(item)" :names="names" />
          </template>
        </RowGroup>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="A group of rows, its states"
    about="RowGroup on the first section's tables, at each count it can be given."
  >
    <LibraryPanel v-for="state in groupStates" :key="state.id" :label="state.label">
      <RowGroup
        class="library-full"
        :heading="state.heading"
        :items="state.items"
        :itemKey="seatKey"
        :level="4"
        :fold="state.fold"
        :testid="`library-group-${state.id}`"
      >
        <template #row="{ item }">
          <SeatRow :code="seatCode(item)" :email="seatEmail(item)" :names="names" />
        </template>
      </RowGroup>
    </LibraryPanel>
  </LibrarySection>

  <ChoicesForYou>
    <li>
      <strong>Bars before the fold:</strong> {{ BARS_SHOWN }} to start. "Folded past 5" shows a
      shorter one.
    </li>
    <li>
      <strong>Unfolding the bars in place, or in a dialog:</strong> in place here, so every answer
      is one press away and the card just grows, up to {{ answers.length }} bars on the tab again. A
      dialog would keep the tab short and could find an answer.
    </li>
    <li>
      <strong>The bars' order:</strong> by count, folded or not, where the tab today keeps the
      form's order. Should a question of few answers keep the form's order, say one that never
      folds?
    </li>
    <li>
      <strong>Rows before a group folds:</strong> {{ TABLES_SHOWN }} to start, so the 31 of North
      Wing and the 28 of South Wing each show {{ TABLES_SHOWN }} with little left to hide. "Folded
      past 5" shows a shorter one.
    </li>
    <li>
      <strong>Unfolding a section in place:</strong> in place too, one section at a time, with one
      "Show all" for the page above the groups, which keeps the focus and turns to "Show fewer" once
      every section is unfolded, however they got there.
    </li>
    <li>
      <strong>Finding a vendor on the Assignments page:</strong> the browser's own find (Ctrl+F)
      cannot reach a folded row. The page's search narrows the rows first, so what it finds shows,
      unless more than {{ TABLES_SHOWN }} match in one section, and "Show all" lets Ctrl+F reach
      every table.
    </li>
    <li>
      <strong>"Show fewer" at the foot:</strong> the button stays under the rows, so after 228 bars
      it is a long way down. Keep it there, or put it at the top of the card as well?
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

.library-sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  width: 100%;
  min-width: 0;
}

.library-today-box {
  max-height: 32rem;
}
</style>
