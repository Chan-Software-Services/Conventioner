import {
  createRouter,
  createWebHistory,
  type NavigationGuard,
  type RouteLocation,
} from 'vue-router';
import { marketPath } from '@/utils/market';
import { loginAddress, safeNext } from '@/utils/signInNext';
import { signedInEmail } from '@/utils/signedIn';
import { SETUP_VIEW_PAGES } from '@/utils/marketPage';
import LoginView from '@/views/LoginView.vue';
import EmailVerificationView from '@/views/EmailVerificationView.vue';
import PasswordResetRequestView from '@/views/PasswordResetRequestView.vue';
import PasswordResetView from '@/views/PasswordResetView.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    return to.path === from.path ? false : { top: 0 };
  },
  routes: [
    {
      path: '/',
      name: 'root',
      redirect: '/markets',
    },
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { public: true },
    },
    {
      path: '/verify-email',
      name: 'verify-email',
      component: EmailVerificationView,
      meta: { public: true },
    },
    {
      path: '/reset-password-request',
      name: 'reset-password-request',
      component: PasswordResetRequestView,
      meta: { public: true },
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: PasswordResetView,
      meta: { public: true },
    },
    {
      path: '/dashboard',
      redirect: '/markets',
    },
    {
      path: '/markets',
      name: 'markets',
      component: () => import('@/views/MarketsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/organizations',
      name: 'organizations',
      component: () => import('@/views/OrganizationsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/organizations/approvals',
      name: 'approvals',
      component: () => import('@/views/ApprovalsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/organizations/approval',
      name: 'approval-link',
      component: () => import('@/views/ApprovalLinkView.vue'),
      meta: { public: true, fitsAPhone: true },
    },
    {
      path: '/invitations',
      name: 'invitations',
      component: () => import('@/views/InvitationsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/account/connected-apps',
      name: 'connected-apps',
      component: () => import('@/views/ConnectedAppsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId',
      name: 'market',
      component: () => import('@/views/MarketLanding.vue'),
    },
    {
      path: `/markets/:marketId/:page(${SETUP_VIEW_PAGES.join('|')})`,
      name: 'market-setup',
      component: () => import('@/views/MarketSetupView.vue'),
      meta: { fitsAPhone: ['applications'] },
    },
    {
      path: '/markets/:marketId/assignments',
      name: 'market-assignments',
      component: () => import('@/views/ResultView.vue'),
      meta: { fitsAPhone: true },
    },
    ...(
      [
        ['assignment', 'settings'],
        ['result', 'assignments'],
      ] as const
    ).map(([old, page]) => ({
      path: `/markets/:marketId/${old}`,
      redirect: (to: RouteLocation) => ({
        path: marketPath(String(to.params.marketId), page),
        query: to.query,
        hash: to.hash,
      }),
    })),
    {
      path: '/markets/:marketId/vendors',
      name: 'vendors',
      component: () => import('@/views/VendorsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/payments',
      name: 'market-payments',
      component: () => import('@/views/PaymentsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/attendance',
      name: 'attendance-status',
      component: () => import('@/views/AttendanceStatusView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/tools',
      name: 'market-tools',
      component: () => import('@/views/ToolsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/stats',
      name: 'market-stats',
      component: () => import('@/views/StatsView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/discord/connected',
      name: 'discord-connected',
      component: () => import('@/views/DiscordConnectedView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/connect/refused',
      name: 'connect-refused',
      component: () => import('@/views/ConnectRefusedView.vue'),
      meta: { public: true, fitsAPhone: true },
    },
    {
      path: '/connect/:requestId',
      name: 'connect-app',
      component: () => import('@/views/ConnectAppView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/import',
      name: 'import-applications',
      component: () => import('@/views/CsvImportView.vue'),
    },
    {
      path: '/markets/:marketId/start-from-csv',
      name: 'start-from-csv',
      component: () => import('@/views/StartFromCsvView.vue'),
    },
    {
      path: '/markets/:marketId/layout/:locationId?',
      name: 'market-layout',
      component: () => import('@/components/layout/LayoutView.vue'),
      meta: { fitsAPhone: true },
    },
    {
      path: '/markets/:marketId/floorplan',
      redirect: (to: RouteLocation) => marketPath(String(to.params.marketId), 'layout'),
    },
    {
      path: '/:marketSlug',
      name: 'market-page',
      component: () => import('@/views/MarketPublicView.vue'),
      meta: { public: true, vendorFacing: true },
      beforeEnter: (to) =>
        typeof to.query.door === 'string'
          ? { name: 'vendor-page', params: to.params, query: to.query, hash: to.hash }
          : true,
    },
    {
      path: '/:marketSlug/vendor',
      name: 'vendor-page',
      component: () => import('@/views/VendorPage.vue'),
      meta: { public: true, vendorFacing: true },
    },
    {
      path: '/:marketSlug/map',
      redirect: (to: RouteLocation) => ({
        name: 'market-page',
        params: to.params,
        query: to.query,
        hash: to.hash,
      }),
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/components/PageNotFound.vue'),
      meta: { public: true },
    },
  ],
});

if (import.meta.env.DEV) {
  const meta = { public: true, fitsAPhone: true } as const;
  router.addRoute({
    path: '/dev/components',
    name: 'component-library',
    component: () => import('@/dev/library/LibraryIndexView.vue'),
    meta,
  });
  router.addRoute({
    path: '/dev/components/:entry',
    name: 'component-library-entry',
    component: () => import('@/dev/library/LibraryEntryView.vue'),
    meta,
  });
}

export const requireSignIn: NavigationGuard = (to) => {
  const user = signedInEmail();

  if (user && to.name === 'login') return safeNext(to.query.next) ?? '/markets';

  if (to.matched.some((record) => record.meta.public === true)) return true;

  if (!user) return loginAddress(to.fullPath);

  return true;
};

router.beforeEach(requireSignIn);

export default router;
