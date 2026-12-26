<script setup lang="ts">
import ElementSettingContainer from '@/components/elements/ElementSettingContainer.vue';
import ElementAssignmentPriority from '@/components/elements/ElementAssignmentPriority.vue';
import ElementAssignmentOptions from '@/components/elements/ElementAssignmentOptions.vue';
import { computed } from 'vue';
import type { FormField, IncompleteApplication, SetupObject } from '@/assets/types/datatypes';
import { marketPath } from '@/utils/market';

const props = defineProps<{
  setupObject: SetupObject;
  formFields: FormField[];
  assignmentOptionsComplete: boolean;
  assignRefusalReason: string | null;
  assignError: string;
  assignIncomplete: IncompleteApplication[];
  marketId: string;
  readOnly: boolean;
  mayAllocate: boolean;
  rulesLockReason: string | null;
  handPlacements: number | null;
  allocated: boolean;
}>();

const emit = defineEmits<{
  (event: 'update:setupObject', value: SetupObject): void;
  (event: 'assign'): void;
}>();

const locked = computed(() => props.readOnly || Boolean(props.rulesLockReason));
</script>

<template>
  <div class="settings-body settings-body-stacked">
    <h2 class="settings-heading" data-testid="assignment-settings-heading">Assignment settings</h2>
    <p v-if="rulesLockReason" class="note" data-testid="assignment-rules-settled">
      {{ rulesLockReason }}
    </p>
    <section class="plan-row plan-row--asymmetric">
      <ElementSettingContainer data-testid="assignment-card-priority">
        <template #setting-title>
          <h2>Assignment priority</h2>
        </template>
        <template #setting-content>
          <ElementAssignmentPriority
            :setupObject="setupObject"
            :formFields="formFields"
            :readonly="locked"
            @update:setupObject="(value) => emit('update:setupObject', value)"
          />
        </template>
      </ElementSettingContainer>
      <ElementSettingContainer>
        <template #setting-title>
          <h2>Assignment options</h2>
        </template>
        <template #setting-content>
          <ElementAssignmentOptions
            :setupObject="setupObject"
            :readonly="locked"
            @update:setupObject="(value) => emit('update:setupObject', value)"
          />
        </template>
      </ElementSettingContainer>
    </section>

    <div v-if="mayAllocate && !rulesLockReason" class="assign-actions">
      <button
        type="button"
        class="btn btn--primary done-button"
        :disabled="!assignmentOptionsComplete || !!assignRefusalReason"
        @click="emit('assign')"
        data-testid="market-setup-assign-button"
      >
        {{ allocated ? 'Allocate tables again' : 'Allocate tables' }}
      </button>
      <p
        v-if="handPlacements !== null && !assignRefusalReason"
        class="assign-disabled-hint"
        data-testid="market-setup-rerun-keeps"
      >
        {{
          handPlacements
            ? `Keeps your ${handPlacements} hand assignment${handPlacements === 1 ? '' : 's'}; allocates tables for everyone else${allocated ? ' again' : ''}.`
            : 'Allocates tables for everyone again.'
        }}
      </p>
      <p
        v-if="assignRefusalReason"
        class="assign-disabled-hint"
        data-testid="market-setup-assign-phase-hint"
      >
        {{ assignRefusalReason }}
      </p>
      <p
        v-else-if="!assignmentOptionsComplete"
        class="assign-disabled-hint"
        data-testid="market-setup-assign-hint"
      >
        Correct the assignment rules above to allocate tables.
      </p>
      <slot name="planStatus" />
      <div v-if="assignError" class="assign-error-banner" data-testid="market-setup-assign-error">
        <template v-if="assignIncomplete.length">
          <span>
            {{ assignIncomplete.length }} approved application{{
              assignIncomplete.length === 1 ? '' : 's'
            }}
            cannot be assigned until {{ assignIncomplete.length === 1 ? 'its' : 'their' }} answers
            are complete:
          </span>
          <ul class="assign-incomplete">
            <li
              v-for="applicant in assignIncomplete"
              :key="applicant.applicationId"
              data-testid="market-setup-assign-incomplete"
            >
              <RouterLink
                :to="`${marketPath(marketId, 'applications')}?application=${encodeURIComponent(applicant.applicationId)}`"
                >{{ applicant.applicantEmail || 'An applicant' }}</RouterLink
              >
              - no {{ applicant.missing.join(', ') }}
            </li>
          </ul>
        </template>
        <span v-else>{{ assignError }}</span>
      </div>
    </div>
    <div v-else-if="$slots.planStatus" class="assign-actions">
      <slot name="planStatus" />
    </div>
  </div>
</template>

<style scoped>
.settings-body {
  align-self: stretch;
  display: flex;
  gap: var(--space-8);
  padding: var(--space-6);
}

.settings-heading {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-xl);
  line-height: 1.3;
  color: var(--mm-black);
}

.settings-body-stacked {
  flex-direction: column;
  gap: var(--space-8);
}

.plan-row {
  display: grid;
  gap: var(--space-8);
  align-items: start;
}

.plan-row--asymmetric {
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
}

.assign-actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
}

.assign-disabled-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  text-align: right;
  max-width: 60ch;
}

.assign-error-banner {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  border: 1px solid var(--mm-red);
  background: color-mix(in srgb, var(--mm-red) 8%, transparent);
  color: var(--mm-red);
  font-size: var(--text-xs);
  line-height: 1.4;
}

.assign-incomplete {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}

.assign-incomplete a {
  padding: 0;
  color: var(--mm-text-link);
  text-decoration: underline;
}
</style>
