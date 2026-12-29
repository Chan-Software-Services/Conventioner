type SharedState =
  | "the profiler's read counts"
  | 'the sign-in counters'
  | "the fixture organizer's whole market list"
  | "the host's network";

interface SerialSpec {
  spec: string;
  shares: SharedState;
}

export const SERIAL_SPECS: readonly SerialSpec[] = [
  { spec: 'a-vendor-signs-in-past-others-wrong-codes', shares: 'the sign-in counters' },
  { spec: 'an-organizer-signs-in-past-others-wrong-tries', shares: 'the sign-in counters' },
  { spec: 'finding-a-market', shares: "the fixture organizer's whole market list" },
  { spec: 'key-screens', shares: "the host's network" },
  { spec: 'markets-opening-words', shares: "the fixture organizer's whole market list" },
  { spec: 'people-at-scale-market', shares: "the profiler's read counts" },
  { spec: 'people-at-scale-organization', shares: "the profiler's read counts" },
  { spec: 'remember-me-on-the-vendor-page', shares: 'the sign-in counters' },
  { spec: 'sign-in-is-bounded', shares: 'the sign-in counters' },
  { spec: 'sign-in-fits-a-phone', shares: "the fixture organizer's whole market list" },
  { spec: 'the-app-bar', shares: "the fixture organizer's whole market list" },
  { spec: 'the-sign-in-says-what-to-do-next', shares: 'the sign-in counters' },
];

export function specPattern(names: readonly string[]): RegExp {
  return new RegExp(`/e2e/(${names.join('|')})\\.spec\\.ts$`);
}

export const serialSpecs = specPattern(SERIAL_SPECS.map(({ spec }) => spec));
