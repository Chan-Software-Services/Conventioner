<script setup lang="ts">
/**
 * The Settings page: the rules and the run (E18/F02/S04, E22/F04/S03), called Assignment until
 * E38/F08/S01. Its heading says "Assignment settings", so it is never taken for the market's own
 * settings on Market Setup.
 *
 * The result used to sit under the rules on one long page; it is a page of its own now
 * (Assignments), and a run lands there. Once rows are stored the button says what a run keeps:
 * every hand placement is a pin, and a run re-places only what the solver placed, so there is no
 * confirmation to ask for. It says "again" only once a table allocation has been run: on pins only
 * nothing has been allocated yet (T316).
 *
 * Assignment priority, Assignment options and Assign used to live in the PLAN - the earliest
 * stage, and the furthest possible point from where they belong. A priority rule names a form
 * field key, so it cannot be written before the form exists, and it is most meaningful once
 * applications are in hand.
 *
 * Assign was worse: the back end already refuses it outside the assignment phase, so a permanently
 * visible, permanently disabled button on the plan explained a rule on every screen instead of
 * applying it on one. The refusal below is the server's own sentence, served on the market read
 * (`assignRefusalReason`), and the server still enforces it - a hidden button is not a rule.
 */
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
  /** The applications a refused run named, each linked to where it can be dealt with (bug 42). */
  assignIncomplete: IncompleteApplication[];
  marketId: string;
  /**
   * This person may not change the rules, by the table: they ride in the plan, so their write asks
   * both the Market Setup row and the Assignment row (E39/F01/S01).
   */
  readOnly: boolean;
  /**
   * This person may allocate tables, by the table's Assignment row alone: a market's owner may set
   * it apart from Market Setup's (E39/F01/S03).
   */
  mayAllocate: boolean;
  /** Why the rules can no longer change, from the market (E22/F02/S02); null while they can. */
  rulesLockReason: string | null;
  /** How many hand placements the stored assignment holds; null when it holds no row. */
  handPlacements: number | null;
  /** A table allocation has been run, as the served allocation says, so a run is a run again. */
  allocated: boolean;
}>();

const emit = defineEmits<{
  (event: 'update:setupObject', value: SetupObject): void;
  (event: 'assign'): void;
}>();

/** The rules cannot change, for either reason. */
const locked = computed(() => props.readOnly || Boolean(props.rulesLockReason));
</script>

<template>
  <div class="settings-body settings-body-stacked">
    <h2 class="settings-heading" data-testid="assignment-settings-heading">Assignment settings</h2>
    <!-- The rules as they were run, and why nothing offers to change them (E22/F02/S02). Only the
         rules' own lock: why this person may change nothing is the frame's to say (T15). -->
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

    <!-- Nothing can be allocated once the rules are settled, or by a person the Assignment row
         refuses, so there is no button to explain. -->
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
      <!-- The phase comes first: a market that may not be assigned at all is not waiting on
           two numbers, and saying so would send the organizer to fix the wrong thing. -->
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
      <!-- A rule edit is a save of the plan, so a save that did not land says so here, above the
           allocation's own error (T271). -->
      <slot name="planStatus" />
      <div v-if="assignError" class="assign-error-banner" data-testid="market-setup-assign-error">
        <!-- A refusal that names applicants hands the organizer to each one: their name with
             nothing to follow left them to go and find it (bug 42). -->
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
    <!-- With no allocation to offer (the rules settled, perhaps by the refusal itself), the plan's
         save still says how it went. -->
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

/* A card ends at its own content, as on the plan (the row rule, E23/F01): stretched to the rules
   beside it, Assignment options was a short card with an empty half. */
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
