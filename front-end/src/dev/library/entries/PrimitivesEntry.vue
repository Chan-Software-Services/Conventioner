<script setup lang="ts">
import { ref } from 'vue';
import IconAddRound from '@/components/icons/IconAddRound.vue';
import IconClickDrag from '@/components/icons/IconClickDrag.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import IconExpandUp from '@/components/icons/IconExpandUp.vue';
import IconMenu from '@/components/icons/IconMenu.vue';
import LibrarySection from '../parts/LibrarySection.vue';
import LibraryPanel from '../parts/LibraryPanel.vue';
import ChoicesForYou from '../parts/ChoicesForYou.vue';
import ReadOut from '../parts/ReadOut.vue';
import { LIBRARY_PATH } from '../catalog';
import { fixture } from '../fixture';

const INTENTS = [
  { label: 'Primary', classes: 'btn--primary' },
  { label: 'Secondary', classes: 'btn--secondary' },
  { label: 'Destructive', classes: 'btn--destructive' },
  { label: "A row's destructive", classes: 'btn--secondary btn--destructive' },
] as const;

const HELD = [
  { label: 'Hover', holds: 'is-hover' },
  { label: 'Held down', holds: 'is-pressed' },
  { label: 'Focus', holds: 'is-focus' },
] as const;

const CROSSES = [
  { label: 'Quiet sign', name: 'Clear the search', classes: '' },
  { label: 'Quiet sign: compact', name: 'Close the note', classes: 'quiet-sign--compact' },
] as const;

const LINK_BUTTONS = [
  { label: 'Link button', name: 'Clear the filters', classes: '' },
  { label: 'Link button: small', name: 'Show the history', classes: 'link-button--small' },
] as const;

const TABS = ['Answers', 'Payments', 'History'] as const;

const TONES = ['neutral', 'positive', 'attention', 'informational', 'destructive'] as const;

const CHOICES = [
  { id: 'form', label: 'On our page', help: "Vendors apply on the market's own page." },
  { id: 'csv', label: 'From a Google Form', help: 'You import its responses.' },
];

const first = fixture.applications[0]!;
const business = ref(first.business);
const name = ref(first.name);
const sells = ref(first.sells);
const section = ref('North Wing');
const toggled = ref(['Open']);
const pressedCount = ref(0);
const chosenCard = ref('form');
const signPressed = ref('');
const openSigns = ref(['Row menu', 'Site menu']);
const linkPressed = ref('');
const rowPressed = ref('');
const openTab = ref<(typeof TABS)[number]>('Answers');

function pressOpener(name: string) {
  signPressed.value = name;
  openSigns.value = openSigns.value.includes(name)
    ? openSigns.value.filter((value) => value !== name)
    : [...openSigns.value, name];
}

function toggle(label: string) {
  toggled.value = toggled.value.includes(label)
    ? toggled.value.filter((value) => value !== label)
    : [...toggled.value, label];
}
</script>

<template>
  <LibrarySection title="Buttons" about=".btn with one intent, standard or compact">
    <LibraryPanel v-for="intent in INTENTS" :key="intent.label" :label="intent.label">
      <button type="button" class="btn" :class="intent.classes" @click="pressedCount++">
        Rest
      </button>
      <button
        v-for="held in HELD"
        :key="held.label"
        type="button"
        class="btn"
        :class="[intent.classes, held.holds]"
        tabindex="-1"
      >
        {{ held.label }}
      </button>
      <button type="button" class="btn" :class="intent.classes" disabled>Disabled</button>
    </LibraryPanel>
    <LibraryPanel label="Compact">
      <button
        v-for="intent in INTENTS"
        :key="intent.label"
        type="button"
        class="btn btn--compact"
        :class="intent.classes"
        @click="pressedCount++"
      >
        {{ intent.label }}
      </button>
      <button type="button" class="btn btn--compact btn--secondary" disabled>Disabled</button>
    </LibraryPanel>
    <LibraryPanel label="Toggle (aria-pressed)">
      <div class="library-row" role="group" aria-label="Statuses">
        <button
          v-for="label in ['Open', 'Approved', 'Rejected']"
          :key="label"
          type="button"
          class="btn btn--secondary"
          :aria-pressed="toggled.includes(label)"
          :data-words="label"
          @click="toggle(label)"
        >
          {{ label }}
        </button>
      </div>
      <ReadOut label="Pressed" :value="toggled" />
    </LibraryPanel>
    <LibraryPanel label="Pressed by you">
      <ReadOut label="Buttons pressed" :value="String(pressedCount)" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="Signs"
    about="A button that holds one drawing: .btn--sign outlined, .quiet-sign with no outline"
  >
    <LibraryPanel label="Outlined arrow">
      <span class="library-sign-row">
        <button
          type="button"
          class="btn btn--secondary btn--compact btn--sign"
          aria-label="Move up"
          @click="signPressed = 'Move up'"
        >
          <IconExpandUp aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--compact btn--sign"
          aria-label="Move down"
          @click="signPressed = 'Move down'"
        >
          <IconExpandDown aria-hidden="true" />
        </button>
        Rest
      </span>
      <span v-for="held in HELD" :key="held.label" class="library-sign-row">
        <button
          type="button"
          class="btn btn--secondary btn--compact btn--sign"
          :class="held.holds"
          :aria-label="`Move up, ${held.label.toLowerCase()}`"
          tabindex="-1"
        >
          <IconExpandUp aria-hidden="true" />
        </button>
        {{ held.label }}
      </span>
      <span class="library-sign-row">
        <button
          type="button"
          class="btn btn--secondary btn--compact btn--sign"
          aria-label="Move up, disabled"
          disabled
        >
          <IconExpandUp aria-hidden="true" />
        </button>
        Disabled
      </span>
    </LibraryPanel>
    <LibraryPanel v-for="cross in CROSSES" :key="cross.label" :label="cross.label">
      <span class="library-sign-row">
        <button
          type="button"
          class="quiet-sign"
          :class="cross.classes"
          :aria-label="cross.name"
          @click="signPressed = cross.name"
        >
          <IconCloseRound aria-hidden="true" />
        </button>
        Rest
      </span>
      <span v-for="held in HELD" :key="held.label" class="library-sign-row">
        <button
          type="button"
          class="quiet-sign"
          :class="[cross.classes, held.holds]"
          :aria-label="`${cross.name}, ${held.label.toLowerCase()}`"
          tabindex="-1"
        >
          <IconCloseRound aria-hidden="true" />
        </button>
        {{ held.label }}
      </span>
      <span class="library-sign-row">
        <button
          type="button"
          class="quiet-sign"
          :class="cross.classes"
          :aria-label="`${cross.name}, disabled`"
          disabled
        >
          <IconCloseRound aria-hidden="true" />
        </button>
        Disabled
      </span>
    </LibraryPanel>
    <LibraryPanel label="Quiet sign: open (aria-expanded)">
      <span class="library-sign-row">
        <button
          type="button"
          class="quiet-sign"
          aria-label="Row menu"
          :aria-expanded="openSigns.includes('Row menu')"
          @click="pressOpener('Row menu')"
        >
          <IconMenu aria-hidden="true" />
        </button>
        {{ openSigns.includes('Row menu') ? 'Open' : 'Closed' }}
      </span>
    </LibraryPanel>
    <LibraryPanel label="Quiet sign: on dark">
      <div class="library-dark">
        <span class="library-sign-row">
          <button
            type="button"
            class="quiet-sign quiet-sign--on-dark"
            aria-label="Close the bar"
            @click="signPressed = 'Close the bar'"
          >
            <IconCloseRound aria-hidden="true" />
          </button>
          Rest
        </span>
        <span v-for="held in HELD" :key="held.label" class="library-sign-row">
          <button
            type="button"
            class="quiet-sign quiet-sign--on-dark"
            :class="held.holds"
            :aria-label="`Close the bar, ${held.label.toLowerCase()}`"
            tabindex="-1"
          >
            <IconCloseRound aria-hidden="true" />
          </button>
          {{ held.label }}
        </span>
        <span class="library-sign-row">
          <button
            type="button"
            class="quiet-sign quiet-sign--on-dark"
            aria-label="Site menu"
            :aria-expanded="openSigns.includes('Site menu')"
            @click="pressOpener('Site menu')"
          >
            <IconMenu aria-hidden="true" />
          </button>
          {{ openSigns.includes('Site menu') ? 'Open' : 'Closed' }}
        </span>
      </div>
    </LibraryPanel>
    <LibraryPanel label="Pressed by you: signs">
      <ReadOut label="Last pressed" :value="signPressed" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="Buttons that read as links"
    about=".link-button, for a button that acts in place; a link that goes somewhere is .link-alone"
  >
    <LibraryPanel v-for="link in LINK_BUTTONS" :key="link.label" :label="link.label">
      <button
        type="button"
        class="link-button"
        :class="link.classes"
        @click="linkPressed = link.name"
      >
        {{ link.name }}
      </button>
      <button
        v-for="held in HELD"
        :key="held.label"
        type="button"
        class="link-button"
        :class="[link.classes, held.holds]"
        tabindex="-1"
      >
        {{ held.label }} look
      </button>
      <button type="button" class="link-button" :class="link.classes" disabled>Disabled</button>
    </LibraryPanel>
    <LibraryPanel label="Link button: in a sentence">
      <p class="library-sentence">
        No vendor matches these filters. Change them or
        <button
          type="button"
          class="link-button link-button--in-text"
          @click="linkPressed = 'see every vendor'"
        >
          see every vendor
        </button>
        instead. Here are the
        <button type="button" class="link-button link-button--in-text is-focus" tabindex="-1">
          focus
        </button>
        and
        <button type="button" class="link-button link-button--in-text" disabled>disabled</button>
        looks.
      </p>
    </LibraryPanel>
    <LibraryPanel label="Pressed by you: links">
      <ReadOut label="Last pressed" :value="linkPressed" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Menu rows" about=".menu-row, a button or a link in a menu's list">
    <LibraryPanel label="Menu row">
      <div class="library-menu" role="menu" aria-label="A menu">
        <button type="button" role="menuitem" class="menu-row" @click="rowPressed = 'Rename'">
          Rename
        </button>
        <button type="button" role="menuitem" class="menu-row" @click="rowPressed = 'Archive'">
          Archive
        </button>
        <RouterLink role="menuitem" class="menu-row" :to="LIBRARY_PATH">All components</RouterLink>
        <button type="button" role="menuitem" class="menu-row" aria-disabled="true">
          Delete, disabled
        </button>
      </div>
    </LibraryPanel>
    <LibraryPanel label="Menu row: held">
      <div class="library-menu" role="menu" aria-label="A menu, held">
        <button
          v-for="held in HELD"
          :key="held.label"
          type="button"
          role="menuitem"
          class="menu-row"
          :class="held.holds"
          tabindex="-1"
        >
          {{ held.label }}
        </button>
        <RouterLink role="menuitem" class="menu-row is-focus" :to="LIBRARY_PATH" tabindex="-1"
          >Focus, on a link</RouterLink
        >
      </div>
    </LibraryPanel>
    <LibraryPanel label="Pressed by you: menu rows">
      <ReadOut label="Last pressed" :value="rowPressed" />
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Tabs" about=".tab, the open one told by aria-selected">
    <LibraryPanel label="Tab">
      <div class="library-tabs" role="tablist" aria-label="Vendor details">
        <button
          v-for="tab in TABS"
          :key="tab"
          type="button"
          role="tab"
          class="tab"
          :aria-selected="tab === openTab"
          @click="openTab = tab"
        >
          {{ tab }}
        </button>
      </div>
      <ReadOut label="Open" :value="openTab" />
    </LibraryPanel>
    <LibraryPanel label="Tab: held">
      <div class="library-tabs" role="tablist" aria-label="Vendor details, held">
        <button
          v-for="held in HELD"
          :key="held.label"
          type="button"
          role="tab"
          class="tab"
          :class="held.holds"
          aria-selected="false"
          tabindex="-1"
        >
          {{ held.label }}
        </button>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Fields" about=".field, .field--select, .field--textarea and .field-label">
    <LibraryPanel label="Text: empty">
      <label class="library-field">
        <span class="field-label">Business name</span>
        <input
          name="business-empty"
          autocomplete="off"
          class="field"
          type="text"
          placeholder="Your business's name"
        />
      </label>
    </LibraryPanel>
    <LibraryPanel label="Text: filled">
      <label class="library-field">
        <span class="field-label">Business name</span>
        <input v-model="business" name="business" autocomplete="off" class="field" type="text" />
      </label>
      <ReadOut label="Typed" :value="business" />
    </LibraryPanel>
    <LibraryPanel label="Text: disabled">
      <label class="library-field">
        <span class="field-label">Full name</span>
        <input
          name="full-name"
          autocomplete="off"
          class="field"
          type="text"
          :value="name"
          disabled
        />
      </label>
    </LibraryPanel>
    <LibraryPanel label="Text: with error, as Pricing marks it">
      <label class="library-field">
        <span class="field-label">Price group</span>
        <input
          name="price-group"
          autocomplete="off"
          class="field error-ringed"
          type="text"
          value=""
          aria-invalid="true"
        />
      </label>
    </LibraryPanel>
    <LibraryPanel label="Text: with error, as Verify email says it">
      <label class="library-field">
        <span class="field-label">Email address</span>
        <input
          name="email"
          autocomplete="off"
          class="field"
          type="email"
          value="not-an-address"
          aria-invalid="true"
          aria-describedby="library-field-error"
        />
        <span id="library-field-error" class="error-line">Enter an email address.</span>
      </label>
    </LibraryPanel>
    <LibraryPanel label="Select: empty">
      <label class="library-field">
        <span class="field-label">Section</span>
        <select name="section-empty" class="field field--select">
          <option value="" disabled selected>Choose a section</option>
          <option>North Wing</option>
          <option>South Wing</option>
        </select>
      </label>
    </LibraryPanel>
    <LibraryPanel label="Select: filled">
      <label class="library-field">
        <span class="field-label">Section</span>
        <select v-model="section" name="section" class="field field--select">
          <option>North Wing</option>
          <option>South Wing</option>
        </select>
      </label>
      <ReadOut label="Chosen" :value="section" />
    </LibraryPanel>
    <LibraryPanel label="Select: disabled">
      <label class="library-field">
        <span class="field-label">Section</span>
        <select name="section-disabled" class="field field--select" disabled>
          <option>North Wing</option>
        </select>
      </label>
    </LibraryPanel>
    <LibraryPanel label="Select: with error, as Pricing marks it">
      <label class="library-field">
        <span class="field-label">Section</span>
        <select name="section-error" class="field field--select error-ringed" aria-invalid="true">
          <option value="" selected>Choose a section</option>
          <option>North Wing</option>
        </select>
      </label>
    </LibraryPanel>
    <LibraryPanel label="Select: a long option, cut before the chevron">
      <label class="library-field">
        <span class="field-label">Which question decides who sits beside whom?</span>
        <select name="question-long" class="field field--select">
          <option>
            What kinds of handmade work will you bring to sell at the market on the day, in order?
          </option>
          <option>North Wing</option>
        </select>
      </label>
    </LibraryPanel>
    <LibraryPanel label="Textarea: filled">
      <label class="library-field">
        <span class="field-label">What kinds of work will you sell?</span>
        <textarea v-model="sells" name="sells" class="field field--textarea"></textarea>
      </label>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Chips" about=".chip in its five tones">
    <LibraryPanel label="Tones">
      <span
        v-for="tone in TONES"
        :key="tone"
        class="chip"
        :class="`chip--${tone}`"
        data-testid="primitives-chip"
        >{{ tone }}</span
      >
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Add-row, drag handle and link" about=".add-row, .drag-handle, .link-alone">
    <LibraryPanel label="Add-row">
      <button type="button" class="add-row">
        <IconAddRound class="add-row__icon" />
        Add a section
      </button>
      <button type="button" class="add-row is-focus" tabindex="-1">
        <IconAddRound class="add-row__icon" />
        Focus
      </button>
    </LibraryPanel>
    <LibraryPanel label="Drag handle">
      <span class="library-handle-row">
        <span class="drag-handle" aria-hidden="true"
          ><IconClickDrag class="drag-handle__icon"
        /></span>
        Rest
      </span>
      <span class="library-handle-row">
        <span class="drag-handle is-hover-ink" aria-hidden="true"
          ><IconClickDrag class="drag-handle__icon"
        /></span>
        Hover
      </span>
    </LibraryPanel>
    <LibraryPanel label="Link alone">
      <RouterLink class="link-alone" :to="LIBRARY_PATH">All components</RouterLink>
      <RouterLink class="link-alone is-underlined" :to="LIBRARY_PATH" tabindex="-1"
        >All components, hovered</RouterLink
      >
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Card grid" about=".card-grid: half cards, and one wide">
    <LibraryPanel label="Half and wide" class="library-wide">
      <div class="card-grid library-grid">
        <div class="library-card">
          <strong>Applications</strong>
          <span>{{ fixture.applications.length }} applications</span>
        </div>
        <div class="library-card">
          <strong>People with access</strong>
          <span>{{ fixture.people.length }} people</span>
        </div>
        <div class="library-card card-grid__wide">
          <strong>A wide card</strong>
          <span>It takes both tracks, at any width.</span>
        </div>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="Note and choice cards" about=".note, .choice-card">
    <LibraryPanel label="Note">
      <p class="note">
        The rules are settled: <RouterLink :to="LIBRARY_PATH">see every component</RouterLink>.
      </p>
    </LibraryPanel>
    <LibraryPanel label="Choice cards">
      <div class="library-stack" role="radiogroup" aria-label="How vendors apply">
        <label
          v-for="choice in CHOICES"
          :key="choice.id"
          class="choice-card"
          :class="{ chosen: chosenCard === choice.id }"
        >
          <input v-model="chosenCard" type="radio" name="library-choice" :value="choice.id" />
          <span class="choice-card-text">
            <span class="choice-card-label">{{ choice.label }}</span>
            <span class="choice-card-help">{{ choice.help }}</span>
          </span>
        </label>
      </div>
      <ReadOut label="Chosen" :value="chosenCard" />
    </LibraryPanel>
    <LibraryPanel label="Choice cards: frozen">
      <div class="library-stack">
        <label class="choice-card disabled chosen">
          <input type="radio" name="library-frozen" checked disabled />
          <span class="choice-card-text">
            <span class="choice-card-label">On our page</span>
            <span class="choice-card-help">Chosen, and settled.</span>
          </span>
        </label>
        <label class="choice-card disabled">
          <input type="radio" name="library-frozen" disabled />
          <span class="choice-card-text">
            <span class="choice-card-label">From a Google Form</span>
            <span class="choice-card-help">Not chosen.</span>
          </span>
        </label>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <ChoicesForYou>
    <li>
      A field has no error state of its own: Pricing rings it in red, Verify email writes a red line
      under it. Which one becomes <code>.field[aria-invalid]</code>, or both?
    </li>
    <li>
      A row's destructive draws as the secondary button: keep it a variant, or give it a name of its
      own?
    </li>
    <li>Are the held hover, pressed and focus copies worth keeping beside the live controls?</li>
  </ChoicesForYou>
</template>

<style scoped>
.btn--primary.is-hover {
  background: var(--brand-fill-hover);
}

.btn--primary.is-pressed {
  background: var(--brand-fill-pressed);
}

.btn--secondary.is-hover {
  background: var(--mm-white-hover);
}

.btn--secondary.is-pressed {
  background: var(--mm-white-pressed);
}

.btn--destructive.is-hover {
  background: var(--mm-grey-hover);
}

.btn--destructive.is-pressed {
  background: var(--mm-grey-pressed);
}

.btn--secondary.btn--destructive.is-hover {
  background: var(--mm-white-hover);
}

.btn--secondary.btn--destructive.is-pressed {
  background: var(--mm-white-pressed);
}

.quiet-sign.is-hover {
  background: color-mix(in srgb, var(--mm-black) 8%, transparent);
  color: var(--mm-black);
}

.quiet-sign.is-pressed {
  background: color-mix(in srgb, var(--mm-black) 16%, transparent);
  color: var(--mm-black);
}

.quiet-sign--on-dark.is-hover {
  background: color-mix(in srgb, var(--mm-white) 12%, transparent);
  color: var(--mm-white);
}

.quiet-sign--on-dark.is-pressed {
  background: color-mix(in srgb, var(--mm-white) 24%, transparent);
  color: var(--mm-white);
}

.link-button.is-hover,
.link-button.is-pressed {
  text-decoration: underline;
}

.menu-row.is-hover,
.menu-row.is-focus {
  background: var(--mm-beige);
}

.menu-row.is-pressed {
  background: var(--mm-beige-hover);
}

.tab.is-hover,
.tab.is-pressed {
  color: var(--mm-black);
}

.is-focus {
  outline: var(--focus-border-width) solid var(--focus-border);
  outline-offset: var(--focus-border-offset);
}

.link-button.is-focus,
.menu-row.is-focus,
.tab.is-focus {
  border-radius: var(--radius-control);
}

a.menu-row.is-focus {
  outline: none;
  box-shadow: var(--focus-halo-inset);
}

.is-hover-ink {
  color: var(--mm-black);
}

.is-underlined {
  text-decoration: underline;
}

.error-ringed {
  border-color: var(--mm-red);
}

.error-line {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.library-field {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.library-row,
.library-stack {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.library-stack {
  flex-direction: column;
  width: 100%;
}

.library-handle-row {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--control-height);
  font-size: var(--text-sm);
}

.library-sign-row {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.library-dark {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-3);
  border-radius: var(--radius-control);
  background: var(--mm-black);
  color: var(--mm-white);
}

.library-sentence {
  margin: 0;
  font-size: var(--text-sm);
}

.library-menu {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  box-shadow: var(--shadow-card);
}

.library-tabs {
  display: flex;
  gap: var(--space-1);
  width: 100%;
  border-bottom: 1px solid var(--mm-border);
}

.library-wide {
  grid-column: 1 / -1;
}

.library-grid {
  width: 100%;
}

.library-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  font-size: var(--text-sm);
}
</style>
