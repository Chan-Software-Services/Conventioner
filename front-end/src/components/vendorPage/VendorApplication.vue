<script setup lang="ts">
import { computed, ref } from 'vue';
import { useApplicationStore } from '@/stores/application';
import { applicationAnswerRows, type AnswerRow } from '@/utils/essentialFields';
import { applicationSection, NO_APPLICATION_CLOSED } from '@/utils/vendorPage';
import AnswerValue from '@/components/AnswerValue.vue';
import VendorApplicationForm from '@/components/vendorPage/VendorApplicationForm.vue';

const store = useApplicationStore();

const section = computed(() =>
  store.page ? applicationSection(store.page, store.application) : 'none',
);

const editing = ref(false);
const formOpen = computed(
  () => editing.value && (section.value === 'apply' || section.value === 'edit'),
);

const kept = store.marketSlug ? store.draftFor(store.marketSlug, store.applicantEmail) : null;
if (kept) {
  if (section.value === 'apply' || section.value === 'edit') editing.value = true;
  else store.dropDraft();
}

function openForm() {
  store.error = null;
  editing.value = true;
}

function saved() {
  editing.value = false;
  window.scrollTo({ top: 0 });
}

const answerRows = computed<AnswerRow[]>(() => {
  const { essential, custom } = applicationAnswerRows(
    store.application?.formData ?? {},
    store.formFields,
  );
  return [...essential, ...custom];
});
</script>

<template>
  <section v-if="section !== 'none'" class="vendor-application">
    <VendorApplicationForm v-if="formOpen" @saved="saved" @cancel="editing = false" />

    <div v-else-if="section === 'apply'" class="vendor-info" data-testid="vendor-page-info">
      <p>You have not applied to this market yet.</p>
      <button
        type="button"
        class="btn btn--primary"
        data-testid="vendor-page-apply-btn"
        @click="openForm"
      >
        Apply
      </button>
    </div>

    <p v-else-if="section === 'closed'" class="vendor-info" data-testid="vendor-page-info">
      {{ NO_APPLICATION_CLOSED }}
    </p>

    <div v-else class="vendor-answers" data-testid="vendor-page-answers">
      <div class="vendor-answers-head">
        <h2>Your answers</h2>
        <button
          v-if="section === 'edit'"
          type="button"
          class="btn btn--secondary btn--compact"
          data-testid="vendor-page-edit-btn"
          @click="openForm"
        >
          Edit
        </button>
      </div>
      <p v-if="answerRows.length === 0" class="vendor-no-answers">No answers submitted yet.</p>
      <dl v-else class="answers-list">
        <div
          v-for="row in answerRows"
          :key="row.key"
          class="answer-row"
          :data-testid="`vendor-page-answer-${row.key}`"
        >
          <dt>{{ row.label }}</dt>
          <dd><AnswerValue :value="row.value" /></dd>
        </div>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.vendor-info {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  margin: 0;
  background: var(--mm-chip-informational);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  padding: var(--space-4);
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-blue);
}

.vendor-info p {
  margin: 0;
}

.vendor-answers-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.vendor-answers-head h2 {
  font-size: var(--text-md);
  color: var(--mm-black);
  margin: 0;
}

.answers-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
}

.answer-row {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.answer-row dt {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
  margin-bottom: var(--space-hairline);
}

.answer-row dd {
  font-size: var(--text-sm);
  color: var(--mm-black);
  margin: 0;
}

.vendor-no-answers {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  padding: var(--space-6);
  margin: 0;
  text-align: center;
}
</style>
