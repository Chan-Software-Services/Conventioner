<script setup lang="ts">
import type { OrganizationLook } from '@/assets/types/datatypes';
import BandedPage from '@/components/BandedPage.vue';
import OrganizationBand from '@/components/OrganizationBand.vue';
import OrganizationLogo from '@/components/OrganizationLogo.vue';
import { lookTokens } from '@/utils/organizationLook';
import LibraryPanel from '../parts/LibraryPanel.vue';
import LibrarySection from '../parts/LibrarySection.vue';

const ORGANIZATION = 'Night Market Co';
const MARKET = 'Spring Fair';
const LONG_MARKET = 'TheLongestNightMarketOfTheWholeSpringSeason';
const DATES = ['Saturday, May 1, 2027', 'Sunday, May 2, 2027'];

const WORDMARK = new Blob(
  [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 48" width="120" height="48">',
    '<circle cx="24" cy="24" r="20" fill="#5b3f8c"/>',
    '<rect x="52" y="10" width="64" height="12" rx="4" fill="#5b3f8c"/>',
    '<rect x="52" y="28" width="44" height="10" rx="4" fill="#e08a1e"/>',
    '</svg>',
  ],
  { type: 'image/svg+xml' },
);

const LOOKS = [
  { id: 'red', label: 'Red', colour: '#c8102e', logo: true },
  { id: 'navy', label: 'Navy', colour: '#1d3557', logo: true },
  { id: 'yellow', label: 'Yellow', colour: '#ffeb3b', logo: true },
  { id: 'white', label: 'White', colour: '#ffffff', logo: true },
  { id: 'logo-alone', label: 'No colour, a logo alone', colour: null, logo: true },
  { id: 'none', label: 'No colour and no logo', colour: null, logo: false },
].map(({ id, label, colour, logo }) => ({
  id,
  label,
  logo: logo ? WORDMARK : null,
  tokens: colour ? lookTokens(colour) : {},
  look: {
    organizationName: ORGANIZATION,
    colour,
    logoVersion: logo ? '1' : null,
  } satisfies OrganizationLook,
}));

const RED = LOOKS[0];
const PAGES = LOOKS.filter(({ id }) => id === 'red' || id === 'logo-alone');
</script>

<template>
  <LibrarySection
    title="The vendor’s band"
    about="The market page’s band with its dates, then the lower band of the vendor’s page, each with its strip along its foot. A button under each takes the colour from the same tokens."
  >
    <LibraryPanel v-for="shown in LOOKS" :key="shown.id" :label="shown.label">
      <div
        class="organization-look"
        :style="shown.tokens"
        :data-testid="`library-organization-look-${shown.id}`"
      >
        <OrganizationBand :look="shown.look" :market-name="MARKET" :logo="shown.logo" name-tag="p">
          <ul class="organization-look__dates">
            <li v-for="date in DATES" :key="date">{{ date }}</li>
          </ul>
        </OrganizationBand>
        <OrganizationBand
          :look="shown.look"
          :market-name="MARKET"
          :logo="shown.logo"
          name-tag="p"
          lower
        />
        <button type="button" class="btn btn--primary">Apply</button>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="The vendor’s page"
    about="The band over the page’s column: with a colour, on its pale shade with everything under the band on one white card; with a logo alone, on white"
  >
    <LibraryPanel v-for="shown in PAGES" :key="shown.id" :label="shown.label">
      <div
        class="organization-look"
        :style="shown.tokens"
        :data-testid="`library-organization-look-page-${shown.id}`"
      >
        <BandedPage
          :look="shown.look"
          :market-name="MARKET"
          :logo="shown.logo"
          name-tag="p"
          :name-testid="`library-banded-page-name-${shown.id}`"
          lower
        >
          <template #facts>
            <ul class="organization-look__dates">
              <li v-for="date in DATES" :key="date">{{ date }}</li>
            </ul>
          </template>
          <button type="button" class="btn btn--primary">Apply</button>
        </BandedPage>
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection title="A long name" about="On the narrowest phone the name wraps in the band">
    <LibraryPanel label="A market name with no space in it">
      <div
        class="organization-look"
        :style="RED.tokens"
        data-testid="library-organization-look-long"
      >
        <OrganizationBand
          :look="RED.look"
          :market-name="LONG_MARKET"
          :logo="RED.logo"
          name-tag="p"
        />
      </div>
    </LibraryPanel>
  </LibrarySection>

  <LibrarySection
    title="The logo"
    about="On its white tile, as in a band, and bare, as in the market bar; contained and never stretched"
  >
    <LibraryPanel label="On the tile">
      <div
        class="organization-look__backdrop"
        :style="RED.tokens"
        data-testid="library-organization-logo-backdrop"
      >
        <OrganizationLogo :source="WORDMARK" :alt="ORGANIZATION" tile />
      </div>
    </LibraryPanel>
    <LibraryPanel label="Bare">
      <OrganizationLogo :source="WORDMARK" :alt="ORGANIZATION" />
    </LibraryPanel>
  </LibrarySection>
</template>

<style scoped>
.organization-look {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 100%;
  min-width: 0;
}

.organization-look__backdrop {
  display: flex;
  justify-content: center;
  width: 100%;
  padding: var(--space-3);
  background: var(--brand-fill);
}

.organization-look__dates {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
}
</style>
