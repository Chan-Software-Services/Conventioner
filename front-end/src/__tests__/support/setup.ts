import { beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

import { refuseRequests } from './noNetwork';

beforeEach(() => {
  setActivePinia(createPinia());
});

if (typeof window !== 'undefined') {
  window.scrollTo = () => {};
}

refuseRequests();

process.env.VITE_SENTRY_DSN = '';
