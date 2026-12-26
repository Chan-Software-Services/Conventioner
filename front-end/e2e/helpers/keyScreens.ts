export type ScreenSize = { width: number; height: number };

export type KeyScreen = {
  name: 'primitives' | 'sign-in';
  ready: string;
  sizes: readonly ScreenSize[];
};

const DESKTOP: ScreenSize = { width: 1920, height: 1080 };
const PHONE: ScreenSize = { width: 390, height: 844 };

export const keyScreens: readonly KeyScreen[] = [
  { name: 'primitives', ready: 'library-entry-primitives', sizes: [DESKTOP, PHONE] },
  { name: 'sign-in', ready: 'login-submit-button', sizes: [DESKTOP, PHONE] },
];

export function pictureName(screen: KeyScreen, size: ScreenSize): string {
  return `${screen.name}-${size.width}.png`;
}
