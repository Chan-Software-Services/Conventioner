export type ScreenSize = { width: number; height: number };

export type KeyScreen = {
  name:
    | 'primitives'
    | 'sign-in'
    | 'markets'
    | 'setup'
    | 'applications'
    | 'assignments'
    | 'payments'
    | 'attendance'
    | 'market-page'
    | 'application-form';
  ready: string;
  sizes: readonly ScreenSize[];
};

const DESKTOP: ScreenSize = { width: 1920, height: 1080 };
const PHONE: ScreenSize = { width: 390, height: 844 };

export const keyScreens: readonly KeyScreen[] = [
  { name: 'primitives', ready: 'library-entry-primitives', sizes: [DESKTOP, PHONE] },
  { name: 'sign-in', ready: 'login-submit-button', sizes: [DESKTOP, PHONE] },
  { name: 'markets', ready: 'markets-result-count', sizes: [DESKTOP, PHONE] },
  { name: 'setup', ready: 'setup-dates-date-display-0', sizes: [DESKTOP] },
  { name: 'applications', ready: 'applications-all-tick', sizes: [DESKTOP, PHONE] },
  { name: 'assignments', ready: 'tables-count-assigned', sizes: [DESKTOP, PHONE] },
  { name: 'payments', ready: 'payments-row', sizes: [DESKTOP, PHONE] },
  { name: 'attendance', ready: 'attendance-row', sizes: [DESKTOP, PHONE] },
  { name: 'market-page', ready: 'market-page-call', sizes: [DESKTOP, PHONE] },
  { name: 'application-form', ready: 'apply-form', sizes: [DESKTOP, PHONE] },
];

export function pictureName(screen: KeyScreen, size: ScreenSize): string {
  return `${screen.name}-${size.width}.png`;
}
