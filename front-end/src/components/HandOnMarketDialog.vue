<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PersonWithAccess } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import type { DialogSubmission } from '@/utils/useDialogSubmit';
import { PEOPLE_CAP, findsPerson, isTheReader } from '@/utils/personChoice';
import { roleWords } from '@/utils/peopleWithAccess';

const props = defineProps<{
  open: boolean;
  marketName: string;
  people: PersonWithAccess[];
  organizationName: string;
  submission: DialogSubmission;
}>();

const emit = defineEmits<{ close: []; confirm: [userId: string]; choose: [] }>();

const chosen = ref('');
const sending = computed(() => props.submission.sending.value);

const choices = computed(() => props.people.filter((person) => !isTheReader(person.email)));

const groups = computed(() => [
  {
    options: choices.value.map((person) => ({
      value: person.email,
      label: person.email,
      address: true,
      detail: roleWords(person, props.organizationName),
    })),
  },
]);

const newOwner = computed(() => choices.value.find((person) => person.email === chosen.value));

watch(newOwner, (person) => {
  if (!person && chosen.value) chosen.value = '';
});

watch(
  () => props.open,
  (opened) => {
    if (opened) chosen.value = '';
  },
  { immediate: true },
);
</script>

<template>
  <AppDialog
    :open="open"
    :title="`Transfer ownership of ${marketName}`"
    testid="hand-on-market"
    destructive
    confirm-label="Transfer ownership"
    :confirm-disabled="!newOwner"
    :submission="submission"
    @close="emit('close')"
    @submit="newOwner && emit('confirm', newOwner.userId)"
  >
    <SearchPicker
      v-model="chosen"
      class="hand-on-picker"
      :groups="groups"
      :finds="findsPerson"
      :cap="PEOPLE_CAP"
      :disabled="sending"
      label="New owner"
      placeholder="Type an address…"
      testid="hand-on-market-picker"
      @update:model-value="emit('choose')"
    />
    <p v-if="newOwner" class="hand-on-text" data-testid="hand-on-market-consequence">
      <EmailAddress :words="newOwner.email" /> becomes its Owner: only they can delete it, give and
      take Admin roles and change who may do what. You stay on it as an Admin, and cannot take it
      back yourself.
    </p>
  </AppDialog>
</template>

<style scoped>
.hand-on-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.hand-on-picker :deep(.field-label) {
  margin-bottom: var(--space-2);
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
