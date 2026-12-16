<script setup lang="ts">
/**
 * The door code, full screen (ADR 0022): what stands at the entrance on market day, on a tablet or
 * a laptop, or printed as a poster.
 *
 * The market's name, its QR code as large as the window allows, the typed code in two groups of
 * three, and one line of instructions. A vendor scans it with their phone's own camera, which opens
 * their vendor page with the code. "Print" lays the same poster on one page, with nothing of the
 * app around it; "New code" asks first, then ends the old code and every poster of it.
 *
 * Under the controls stands the market's self check-in switch, "Vendors check themselves in and
 * out" (T496), since the door code is the vendor's door. While it is off the poster's place says
 * so, and no code is shown, made or printed: the code stays stored, and it and every poster of it
 * work again once the switch is turned on.
 *
 * A modal over the whole window rather than an `AppDialog`, which is a small window over the page:
 * it holds the page behind inert, takes Escape while it is on top, and gives focus back to what
 * opened it, as every modal here does ([dialogs](docs/implementation/conventions/dialogs.md)). Its
 * one confirmation is an `AppDialog`, teleported beside it, so it is a sibling and not a window
 * inside a window. Nothing closes the confirmation while the new code is being made, and each opening
 * starts fresh (T411).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { getApiErrorMessage } from '@/utils/api';
import {
  doorCodeInWords,
  makeDoorCode,
  readDoorCode,
  setSelfCheckIn,
  type DoorCode,
} from '@/utils/doorCode';
import { qrDrawing } from '@/utils/qrDrawing';
import { signedInEmail } from '@/utils/signedIn';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import { useFocusGoesBack } from '@/utils/useFocusGoesBack';
import { useModalRoot } from '@/utils/useModalRoot';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { getFormattedTimestamp } from '@/utils/utils';

const props = defineProps<{ marketId: string; marketName: string }>();
const emit = defineEmits<{ close: [] }>();

const door = ref<DoorCode | null>(null);
const readError = ref('');
/** The screen's error line: the first code's making, from the empty state, or the switch's write.
 *  A new code's failure is the confirmation's own. */
const screenError = ref('');
const making = ref(false);
/** The switch's write is out: it is held, so one turn is one write. */
const switching = ref(false);
const confirming = ref(false);
const newCode = useDialogSubmit({
  opening: () => confirming.value,
  failure: 'No new door code was made.',
});

const closeButton = ref<HTMLButtonElement | null>(null);
const printButton = ref<HTMLButtonElement | null>(null);
const switchInput = ref<HTMLInputElement | null>(null);

const modalRoot = useModalRoot(() => true);
useEscapeToClose(
  () => true,
  () => emit('close'),
);
useFocusGoesBack(() => true);

/** Vendors check themselves in and out here; null until the door code is read. */
const selfCheckIn = computed(() => door.value?.selfCheckIn ?? null);
/** The code to show: none while the switch is off, though the market keeps it. */
const live = computed(() => (door.value?.selfCheckIn && door.value.code ? door.value : null));
const drawing = computed(() => (live.value ? qrDrawing(live.value.url) : null));

const madeBy = computed(() => {
  const by = live.value?.madeBy ?? '';
  return by.toLowerCase() === (signedInEmail() ?? '').toLowerCase() ? 'you' : by;
});

async function load(): Promise<void> {
  readError.value = '';
  try {
    door.value = await readDoorCode(props.marketId);
  } catch (err: unknown) {
    readError.value = getApiErrorMessage(err, 'The door code could not be loaded.');
  }
}

/** The first code. The view shows what the server answered. */
async function makeFirst(): Promise<void> {
  if (making.value) return;
  making.value = true;
  screenError.value = '';
  try {
    door.value = await makeDoorCode(props.marketId);
  } catch (err: unknown) {
    screenError.value = getApiErrorMessage(err, 'No new door code was made.');
    return;
  } finally {
    making.value = false;
  }
  // The button pressed is gone with the empty state, so focus goes to what comes next.
  await nextTick();
  printButton.value?.focus();
}

/** A new code, which ends the old. The view shows what the server answered. */
async function confirmNew(): Promise<void> {
  await newCode.submit(() => makeDoorCode(props.marketId), {
    done: (made) => {
      door.value = made;
      confirming.value = false;
    },
  });
}

/**
 * The switch, turned. It is held as turned while its write is out, the screen under it as stored,
 * then both show what the server answered; a refused turn was never the market's, so it goes back.
 */
async function turnSelfCheckIn(): Promise<void> {
  const input = switchInput.value;
  if (!input || switching.value) return;
  switching.value = true;
  screenError.value = '';
  try {
    door.value = await setSelfCheckIn(props.marketId, input.checked);
  } catch (err: unknown) {
    screenError.value = getApiErrorMessage(err, 'That was not saved.');
  } finally {
    switching.value = false;
  }
  // The box holds what was clicked, which Vue leaves alone where the stored state did not change.
  input.checked = door.value?.selfCheckIn ?? false;
  // Held, the switch lost the focus it was turned with; focus moved on since is left where it is.
  await nextTick();
  const focused = document.activeElement;
  if (!focused || focused === document.body || focused === input) input.focus();
}

function askForANewCode(): void {
  screenError.value = '';
  confirming.value = true;
}

function print(): void {
  window.print();
}

onMounted(async () => {
  await nextTick();
  closeButton.value?.focus();
  await load();
});
</script>

<template>
  <Teleport to="body">
    <div
      ref="modalRoot"
      class="door-code"
      role="dialog"
      aria-modal="true"
      :aria-label="`Door code for ${marketName}`"
      data-testid="door-code"
    >
      <ScrollBox class="door-code-box" testid="door-code-scroll">
        <div class="door-code-screen">
          <div class="door-code-controls">
            <button
              ref="closeButton"
              type="button"
              class="btn btn--secondary"
              data-testid="door-code-close"
              @click="emit('close')"
            >
              Close
            </button>
            <span v-if="live" class="door-code-actions">
              <button
                ref="printButton"
                type="button"
                class="btn btn--secondary"
                data-testid="door-code-print"
                @click="print"
              >
                Print
              </button>
              <button
                type="button"
                class="btn btn--secondary"
                data-testid="door-code-new"
                @click="askForANewCode"
              >
                New code
              </button>
            </span>
          </div>

          <div v-if="selfCheckIn !== null" class="door-code-self">
            <label class="door-code-self-label" for="door-code-self-switch">
              <input
                id="door-code-self-switch"
                ref="switchInput"
                type="checkbox"
                role="switch"
                :checked="selfCheckIn"
                :disabled="switching"
                aria-describedby="door-code-self-help"
                data-testid="door-code-self-switch"
                @change="turnSelfCheckIn"
              />
              <span>Vendors check themselves in and out</span>
            </label>
            <p id="door-code-self-help" class="door-code-self-help">
              While this is off, only organizers check vendors in and out, on Attendance.
            </p>
          </div>

          <div class="door-code-poster">
            <h1 class="door-code-market" data-testid="door-code-market">{{ marketName }}</h1>
            <ReadFailed v-if="readError" name="door-code" :message="readError" @retry="load" />
            <p v-else-if="!door" class="door-code-note">Loading…</p>
            <p v-else-if="!selfCheckIn" class="door-code-note" data-testid="door-code-off">
              Vendors' own check-in and check-out are off. Turn them on to show the door code.
            </p>
            <template v-else-if="live && drawing">
              <svg
                class="door-code-qr"
                :viewBox="`0 0 ${drawing.side} ${drawing.side}`"
                shape-rendering="crispEdges"
                role="img"
                aria-label="QR code to check in or out"
                :data-url="live.url"
                data-testid="door-code-qr"
              >
                <rect :width="drawing.side" :height="drawing.side" fill="white" />
                <path :d="drawing.path" fill="black" />
              </svg>
              <p class="door-code-value" data-testid="door-code-value">
                {{ doorCodeInWords(live.code) }}
              </p>
              <p class="door-code-instruction" data-testid="door-code-instruction">
                Scan with your phone's camera to check in or out
              </p>
              <!-- Who made it and when, for whoever stands the screen at the door; not on the poster. -->
              <p class="door-code-made" data-testid="door-code-made">
                <EmailAddress :words="`Made ${getFormattedTimestamp(live.madeAt)} by ${madeBy}`" />
              </p>
            </template>
            <template v-else>
              <p class="door-code-note">
                This market has no door code yet. Make one, then show it at the entrance or print it
                as a poster.
              </p>
              <button
                type="button"
                class="btn btn--primary"
                :disabled="making"
                data-testid="door-code-make"
                @click="makeFirst"
              >
                Make a door code
              </button>
            </template>
            <p v-if="screenError" class="door-code-error" role="alert">
              {{ screenError }}
            </p>
          </div>
        </div>
      </ScrollBox>
    </div>

    <AppDialog
      :open="confirming"
      title="Make a new door code?"
      testid="door-code-new-confirm"
      confirmLabel="Make a new code"
      destructive
      :submission="newCode"
      @close="confirming = false"
      @submit="confirmNew"
    >
      <p class="door-code-confirm">The current code and every printed poster of it stop working.</p>
    </AppDialog>
  </Teleport>
</template>

<style scoped>
/* The whole window, white, above the app bar and drawers and under its dialogs (100). */
.door-code {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: flex;
  flex-direction: column;
  background: var(--mm-white);
  color: var(--mm-black);
}

.door-code-box {
  flex: 1 1 auto;
}

/* The window's height to the letter, so the QR code below has a height to give way to; what still
   cannot fit a short window runs past it, and the box scrolls that. */
.door-code-screen {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  height: 100dvh;
  padding: var(--space-4) var(--space-6) var(--space-6);
}

.door-code-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
}

/* The switch and its help line, under the controls and never on the poster. */
.door-code-self-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
}

.door-code-self-label:has(input:disabled) {
  color: var(--mm-text-muted);
}

.door-code-self-help {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

.door-code-made {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.door-code-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-inline-start: auto;
}

/* The poster: everything is centred, and the QR code takes whatever height the rest leaves. Safely,
   since in a window too short for it plain `center` runs it past the top too, where nothing scrolls
   to, over the controls. */
.door-code-poster {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  justify-content: safe center;
  align-items: center;
  gap: var(--space-4);
  text-align: center;
}

.door-code-market {
  margin: 0;
  font-size: var(--text-xl);
  overflow-wrap: anywhere;
}

/* A square the width of the window, which gives up height where the rest needs it (a laptop's
   short window): the code is then drawn as large as the box allows, centred, `viewBox` keeping it
   square. */
.door-code-qr {
  flex: 0 1 auto;
  width: 100%;
  aspect-ratio: 1;
  min-height: 12rem;
}

/* The typed code, for a vendor whose camera will not read the QR code: the scale's display figure,
   spaced so that two groups of three read as such. */
.door-code-value {
  margin: 0;
  font-size: var(--text-2xl);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.12em;
  white-space: nowrap;
}

.door-code-instruction {
  margin: 0;
  font-size: var(--text-lg);
}

.door-code-note {
  max-width: 32rem;
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-md);
}

.door-code-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.door-code-confirm {
  margin: 0;
}

@media (width <= 640px) {
  .door-code-screen {
    padding: var(--space-3) var(--space-4) var(--space-4);
  }

  .door-code-market {
    font-size: var(--text-lg);
  }

  /* One line at 390: at --text-lg it wrapped, and its last word fell to a line of its own. */
  .door-code-instruction {
    font-size: var(--text-md);
  }
}

/* The poster, on paper: the same screen laid on one page, at a size read from across a doorway. In
   this block, so each rule is as specific as the screen's own and wins after it. */
@media print {
  .door-code {
    position: static;
    break-inside: avoid;
  }

  .door-code-screen {
    height: auto;
    padding: 0;
  }

  .door-code-controls,
  .door-code-self,
  .door-code-made,
  .door-code-error {
    display: none;
  }

  .door-code-poster {
    gap: var(--space-6);
  }

  .door-code-market {
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 28pt;
  }

  .door-code-qr {
    flex: none;
    width: 14cm;
    height: 14cm;
    min-height: 0;
  }

  .door-code-value {
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 44pt;
  }

  .door-code-instruction {
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- print's own unit, not the screen's type scale */
    font-size: 18pt;
  }
}
</style>

<!-- Not scoped: the app is a sibling of this screen under `body`, so while it is open printing
     hides the app and the page carries the poster alone. -->
<style>
@media print {
  @page {
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- the sheet's own margin, in print's units, not the screen's spacing */
    margin: 1.5cm;
  }

  body:has(> .door-code) > :not(.door-code) {
    display: none !important;
  }
}
</style>
