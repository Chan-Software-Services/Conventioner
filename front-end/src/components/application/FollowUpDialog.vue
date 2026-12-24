<script setup lang="ts">
/**
 * Marking an application as needing a follow-up (E34/F02/S01).
 *
 * Who will reach out - the reviewer, unless they name someone else with a role on the market,
 * explicit or through its organization, found by typing part of their address (T204) - and, if they
 * like, what is needed. Words in the field that choose no one hold the button back, so a follow-up
 * never goes to someone the field does not name. What is needed is the vendor's notes, where every
 * surface reads them, so the box opens on the note already there: the reviewer
 * adds to it, and never writes over it unseen. The box is offered only to someone the table lets
 * write vendor notes: a chosen Viewer marks the follow-up without it (E38/F07/S03).
 * Nothing is sent to the owner.
 *
 * Its parent writes the follow-up, so its parent makes the write's `submission` and hands it down
 * (T411): the shell holds the dialog while it is out and says its refusal.
 */
import { computed, nextTick, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import { PEOPLE_CAP, findsPerson, personOption } from '@/utils/personChoice';
import type { DialogSubmission } from '@/utils/useDialogSubmit';
import type { NotesUnread } from '@/utils/vendorNotes';

const props = defineProps<{
  open: boolean;
  applicantEmail: string;
  /** The addresses of everyone with a role on the market, as the market read serves them. */
  people: string[];
  /** The reviewer's own address: the owner unless they choose another. */
  me: string;
  /** The vendor's note as it stands, which the box opens on. */
  note?: string;
  unread?: NotesUnread | null;
  /** Whether this person may write the vendor's notes: the box is offered only then. */
  writesNotes: boolean;
  /** The parent's write of the follow-up, keyed by this dialog's opening. */
  submission: DialogSubmission;
}>();

/** What is needed rides along only when the box was offered. */
const emit = defineEmits<{
  close: [];
  confirm: [{ ownerEmail: string; note?: string }];
  readNotes: [];
}>();

const owner = ref(props.me);
const needed = ref('');
const dialog = ref<InstanceType<typeof AppDialog> | null>(null);
const box = ref<HTMLTextAreaElement | null>(null);
const retried = ref(false);
const parkedOn = ref<Element | null>(null);
const offersTheBox = computed(() => props.writesNotes && !props.unread);

/** The reviewer is offered when the read offers no one, so the field names what would be sent. */
const groups = computed(() => [
  { options: (props.people.length ? props.people : [props.me]).map(personOption) },
]);

watch(
  () => props.open,
  (opened) => {
    if (!opened) return;
    owner.value = props.people.includes(props.me) ? props.me : (props.people[0] ?? props.me);
    needed.value = props.note ?? '';
    endTheRetry();
  },
  { immediate: true },
);

function endTheRetry() {
  retried.value = false;
  parkedOn.value = null;
}

async function followTheRetry() {
  await nextTick();
  if (!retried.value) return;
  const focused = document.activeElement;
  const focusWaits = focused === document.body || focused === parkedOn.value;
  if (focusWaits && box.value) box.value.focus();
  if (focusWaits && !box.value && props.unread?.why === 'waiting') {
    void dialog.value?.focusInside();
    parkedOn.value = document.activeElement;
    return;
  }
  endTheRetry();
}

function readAgain() {
  retried.value = true;
  emit('readNotes');
  return followTheRetry();
}

watch(
  () => props.unread ?? null,
  (unread) => {
    if (!props.open) return;
    if (!unread) needed.value = props.note ?? '';
    return followTheRetry();
  },
);
</script>

<template>
  <AppDialog
    ref="dialog"
    :open="open"
    title="Needs a follow-up"
    testid="follow-up"
    confirm-label="Mark for follow-up"
    :confirm-disabled="!owner"
    :submission="submission"
    @close="emit('close')"
    @submit="
      emit(
        'confirm',
        offersTheBox ? { ownerEmail: owner, note: needed.trim() } : { ownerEmail: owner },
      )
    "
  >
    <p class="follow-up-who">{{ applicantEmail }}'s application waits until someone reaches out.</p>
    <SearchPicker
      v-model="owner"
      class="follow-up-owner"
      :groups="groups"
      :finds="findsPerson"
      :cap="PEOPLE_CAP"
      label="Who will follow up"
      placeholder="Type an address…"
      testid="follow-up-owner"
    />
    <template v-if="writesNotes && unread">
      <p class="follow-up-label">Their notes</p>
      <ReadFailed
        v-if="unread.why === 'failed'"
        class="follow-up-unread"
        name="follow-up-notes"
        :message="unread.message"
        @retry="readAgain"
      />
      <p v-else class="follow-up-waiting" role="status" data-testid="follow-up-notes-loading">
        Loading…
      </p>
    </template>
    <template v-else-if="writesNotes">
      <label class="follow-up-label" for="follow-up-note"
        >Their notes: what is needed (optional)</label
      >
      <textarea
        id="follow-up-note"
        ref="box"
        v-model="needed"
        class="field"
        rows="3"
        data-testid="follow-up-note"
        placeholder="Kept in their notes"
      ></textarea>
    </template>
  </AppDialog>
</template>

<style scoped>
.follow-up-who {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

/* The dialog spaces its children; a label sits on the control it names. */
.follow-up-label {
  display: block;
  margin: 0 0 calc(-1 * var(--space-2));
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.follow-up-label + .follow-up-unread {
  margin: 0;
}

.follow-up-waiting {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

/* The picker's label reads as the box's below it does, as far above its field. */
.follow-up-owner :deep(.field-label) {
  margin-bottom: var(--space-2);
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
