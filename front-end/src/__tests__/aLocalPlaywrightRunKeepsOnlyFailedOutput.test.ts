// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';

import {
  LOADS_A_CONFIG,
  playwrightConfigWith,
  restoreStackVars,
  SLOT_7,
} from './helpers/aStackOfItsOwn';

afterEach(restoreStackVars);

describe("what a Playwright run keeps of a test's output", () => {
  it(
    "a local run keeps only a failed test's",
    async () => {
      expect((await playwrightConfigWith(SLOT_7)).preserveOutput).toBe('failures-only');
    },
    LOADS_A_CONFIG,
  );

  it(
    "CI keeps every test's",
    async () => {
      expect((await playwrightConfigWith({ ...SLOT_7, CI: 'true' })).preserveOutput).toBe('always');
    },
    LOADS_A_CONFIG,
  );
});
