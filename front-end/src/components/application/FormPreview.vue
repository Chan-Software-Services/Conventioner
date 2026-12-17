<script setup lang="ts">
import { computed } from 'vue';
import { type ApplicationForm, type EssentialFormOptions } from '@/assets/types/datatypes';
import EssentialApplicationFields from './EssentialApplicationFields.vue';
import LongQuestion, { isLongQuestion } from './LongQuestion.vue';

const props = defineProps<{
  applicationForm: ApplicationForm | null;
  essentialOptions?: EssentialFormOptions | null;
}>();

const sortedFields = computed(() => {
  if (!props.applicationForm?.fields) return [];
  return [...props.applicationForm.fields].sort((a, b) => a.order - b.order);
});

const hasFields = computed(() => sortedFields.value.length > 0);

/**
 * The preview renders the same essential component the applicant gets, disabled. Rankings are
 * seeded here (the disabled component never writes), so the preview shows the plan's order.
 */
const essentialPreviewData = computed<Record<string, unknown>>(() => ({
  essential_section_ranking: props.essentialOptions?.sections ?? [],
  essential_table_type_ranking: props.essentialOptions?.tableTypes ?? [],
}));
</script>

<template>
  <div class="form-preview" data-testid="form-preview">
    <div class="preview-banner">
      <span class="preview-badge">PREVIEW</span>
      Applicant view
    </div>

    <div v-if="essentialOptions" class="preview-essential" data-testid="form-preview-essential">
      <EssentialApplicationFields
        :options="essentialOptions"
        :modelValue="essentialPreviewData"
        prefix="form-preview"
        email="applicant@example.com"
        disabled
      />
      <div class="preview-custom-divider">Your questions</div>
    </div>

    <div v-if="!hasFields" class="preview-empty" data-testid="form-preview-empty">
      <p>Add fields to preview the application form.</p>
    </div>

    <form v-else class="preview-form" @submit.prevent>
      <div
        v-for="(field, fieldIdx) in sortedFields"
        :key="fieldIdx"
        class="preview-field"
        :data-testid="`form-preview-field-${field.key}`"
      >
        <!-- Each question names its control, as the live form does: the preview's labels pointed at
             nothing, so a screen reader announced every field here as unnamed (bug 44). -->
        <component
          :is="isLongQuestion(field) ? 'span' : 'label'"
          :id="`preview-${field.key}-label`"
          class="preview-label"
          :for="
            field.type === 'multi_select' || isLongQuestion(field)
              ? undefined
              : `preview-${field.key}`
          "
          :aria-hidden="isLongQuestion(field) ? 'true' : undefined"
        >
          {{ field.label }}
          <span
            v-if="field.required"
            class="preview-required"
            :data-testid="`preview-${field.key}-required`"
            >*</span
          >
        </component>

        <p v-if="field.helpText" class="preview-help">{{ field.helpText }}</p>

        <!-- Past 12 options, as an applicant gets it: its field takes these words as its name. -->
        <LongQuestion
          v-if="isLongQuestion(field)"
          class="preview-long"
          :field="field"
          :model-value="field.type === 'multi_select' ? [] : ''"
          :testid="`form-preview-input-${field.key}`"
          :field-id="`preview-${field.key}`"
          disabled
          previewing
        />

        <input
          v-else-if="field.type === 'text' || field.type === 'email'"
          :id="`preview-${field.key}`"
          class="preview-input"
          :type="field.type === 'email' ? 'email' : 'text'"
          :placeholder="`Enter ${field.label.toLowerCase()}`"
          disabled
        />

        <input
          v-else-if="field.type === 'number'"
          :id="`preview-${field.key}`"
          class="preview-input"
          type="number"
          :placeholder="`Enter ${field.label.toLowerCase()}`"
          disabled
        />

        <input
          v-else-if="field.type === 'date'"
          :id="`preview-${field.key}`"
          class="preview-input"
          type="date"
          disabled
        />

        <input
          v-else-if="field.type === 'checkbox'"
          :id="`preview-${field.key}`"
          class="preview-checkbox"
          type="checkbox"
          disabled
        />

        <select
          v-else-if="field.type === 'select'"
          :id="`preview-${field.key}`"
          class="field field--select preview-select"
          disabled
        >
          <option value="">-- Select --</option>
          <option v-for="(opt, optIdx) in field.options" :key="optIdx" :value="opt">
            {{ opt }}
          </option>
        </select>

        <div
          v-else-if="field.type === 'multi_select'"
          class="preview-multiselect"
          role="group"
          :aria-labelledby="`preview-${field.key}-label`"
        >
          <label
            v-for="(opt, optIdx) in field.options"
            :key="optIdx"
            class="preview-checkbox-label"
          >
            <input type="checkbox" disabled />
            <span>{{ opt }}</span>
          </label>
        </div>

        <div v-else class="preview-unsupported">Unknown field type: {{ field.type }}</div>
      </div>
    </form>
  </div>
</template>

<style scoped>
.form-preview {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.preview-banner {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  border-radius: var(--radius-control);
  font-size: var(--text-xs);
  color: var(--mm-text-yellow-on-tint);
}

.preview-badge {
  background: var(--mm-yellow);
  color: var(--mm-black);
  border-radius: var(--radius-control);
  padding: var(--space-hairline) var(--space-2);
  font-weight: 600;
  font-size: var(--text-xs);
}

.preview-essential {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.preview-custom-divider {
  font-size: var(--text-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--mm-text-muted);
  border-bottom: 1px solid var(--mm-border);
  padding-bottom: var(--space-1);
}

.preview-empty {
  text-align: center;
  padding: var(--space-12);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.preview-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.preview-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.preview-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.preview-required {
  color: var(--mm-red);
}

.preview-help {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin: 0;
}

.preview-input {
  height: 32px;
  padding: var(--space-1) var(--space-3);
  font-size: var(--text-xs);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
}

/* The primitive, at the height and type of the preview's other fields. */
.preview-select,
.preview-long :deep(.field) {
  height: 32px;
  font-size: var(--text-xs);
}

.preview-checkbox {
  align-self: flex-start;
  width: 16px;
  height: 16px;
}

.preview-checkbox-label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--mm-black);
}

.preview-multiselect {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-2);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
}

.preview-unsupported {
  font-size: var(--text-xs);
  color: var(--mm-red);
  font-style: italic;
}
</style>
