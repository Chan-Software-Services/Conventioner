<script setup lang="ts">
import { useId } from 'vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import {
  DETAILS_NOT_LISTED,
  freeHalfOn,
  freeTableOn,
  instagramLink,
  websiteLink,
  type TableCard,
} from '@/utils/publicMap';
import type { TablePaint } from './publicMapPaint';

defineProps<{
  card: TableCard;
  day: string;
  hallName: string;
  paint: TablePaint | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const headingId = `public-map-card-${useId()}`;

const HALF_NAMES = { left: 'Left half', right: 'Right half' } as const;
</script>

<template>
  <section class="public-map-card" :aria-labelledby="headingId" data-testid="public-map-card">
    <div class="public-map-card__head">
      <div class="public-map-card__where">
        <h2 :id="headingId" class="public-map-card__title">
          <span class="visually-hidden">Table </span>
          <span
            class="public-map-card__code"
            :style="paint ? { background: paint.fill, borderColor: paint.edge } : undefined"
            data-testid="public-map-card-code"
            >{{ card.code }}</span
          >
        </h2>
        <p class="public-map-card__hall" data-testid="public-map-card-hall">{{ hallName }}</p>
      </div>
      <button
        type="button"
        class="public-map-card__close"
        aria-label="Close"
        data-testid="public-map-card-close"
        @click="emit('close')"
      >
        <IconCloseRound aria-hidden="true" />
      </button>
    </div>
    <div
      v-for="part in card.halves"
      :key="part.side"
      class="public-map-card__part"
      :data-testid="part.side === 'whole' ? 'public-map-card-whole' : 'public-map-card-half'"
    >
      <h3 v-if="part.side !== 'whole'" class="public-map-card__half">
        {{ HALF_NAMES[part.side] }}
      </h3>
      <p v-if="!part.seat" class="public-map-card__note">
        {{ part.side === 'whole' ? freeTableOn(day) : freeHalfOn(day) }}
      </p>
      <p v-else-if="!part.seat.name" class="public-map-card__note">
        {{ DETAILS_NOT_LISTED }}
      </p>
      <template v-else>
        <p class="public-map-card__name" data-testid="public-map-card-name">
          {{ part.seat.name }}
        </p>
        <dl
          v-if="websiteLink(part.seat.website) || instagramLink(part.seat.instagram)"
          class="public-map-card__links"
        >
          <template v-if="websiteLink(part.seat.website)">
            <dt class="visually-hidden">Website</dt>
            <dd>
              <a
                :href="websiteLink(part.seat.website)!.href"
                target="_blank"
                rel="noopener noreferrer"
                class="public-map-card__link"
                data-testid="public-map-card-website"
                >{{ websiteLink(part.seat.website)!.text }}</a
              >
            </dd>
          </template>
          <template v-if="instagramLink(part.seat.instagram)">
            <dt class="visually-hidden">Instagram</dt>
            <dd>
              <a
                :href="instagramLink(part.seat.instagram)!.href"
                target="_blank"
                rel="noopener noreferrer"
                class="public-map-card__link"
                data-testid="public-map-card-instagram"
                >{{ instagramLink(part.seat.instagram)!.text }}</a
              >
            </dd>
          </template>
        </dl>
      </template>
    </div>
  </section>
</template>

<style scoped>
.public-map-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  overflow-wrap: anywhere;
}

.public-map-card__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.public-map-card__where {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
  min-width: 0;
}

.public-map-card__title {
  display: flex;
  min-width: 0;
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
}

.public-map-card__code {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--space-8) + var(--space-3));
  min-height: var(--space-6);
  padding-inline: var(--space-2);
  border: 1.5px solid var(--mm-border-soft);
  border-radius: var(--radius-bubble);
  background: var(--layout-floor);
  color: var(--mm-black);
  font-variant-numeric: tabular-nums;
  text-align: center;
  overflow-wrap: anywhere;
}

.public-map-card__hall {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.public-map-card__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: var(--control-height-compact);
  height: var(--control-height-compact);
  padding: 0;
  border: none;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--mm-text-muted);
  cursor: pointer;
}

.public-map-card__close:hover {
  background: var(--layout-floor);
  color: var(--mm-black);
}

.public-map-card__close svg {
  width: var(--space-4);
  height: var(--space-4);
}

.public-map-card__note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.public-map-card__part {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.public-map-card__half {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.public-map-card__name {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  line-height: 1.2;
}

.public-map-card__links {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  margin: 0;
}

.public-map-card__links dd {
  max-width: 100%;
  margin: 0;
}

.public-map-card__link {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-height: var(--control-height-compact);
  padding: 0 var(--space-3);
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-pill);
  color: var(--mm-black);
  font-size: var(--text-xs);
  text-decoration: none;
}

.public-map-card__link:hover {
  border-color: var(--layout-section-4-edge);
  background: var(--layout-section-4-fill);
}
</style>
