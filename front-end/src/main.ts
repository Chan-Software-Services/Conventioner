import './assets/main.css';

import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from './App.vue';
import router from './router';
import { routerSettled } from '@/utils/routerReady';
import { loadTheHeadingSpace } from '@/utils/headingSpace';
import { installSessionEnded } from '@/utils/sessionEnded';
import { installMarketChanged } from '@/stores/market';
import { PAGE_FAILED, watchPageFailed } from '@/utils/pageFailed';
import { installErrorTracking, loadErrorTrackingAfterFirstPaint } from '@/utils/errorTracking';

const app = createApp(App);

app.use(createPinia());
installErrorTracking(app, router);
app.provide(PAGE_FAILED, watchPageFailed(router));
app.use(router);

installSessionEnded(router);
installMarketChanged();
void loadTheHeadingSpace();

routerSettled(router).then(() => {
  app.mount('#app');
  loadErrorTrackingAfterFirstPaint();
});
