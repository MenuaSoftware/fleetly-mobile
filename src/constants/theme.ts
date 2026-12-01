/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

/**
 * Fleetly's tokens, the same as the admin panel's globals.css and the
 * rules in ../fleetly/docs/design.md (AK Lease's design system with
 * Fleetly's crimson). Use these, never a loose hex value in a screen.
 *
 * background is the screen (Paper), backgroundElement a card on it,
 * backgroundSelected a hairline or a pressed surface, night the one
 * dark card for what matters most on a screen.
 */
export const Colors = {
  light: {
    text: '#111115',
    textSecondary: '#55555E',
    textTertiary: '#8A8A93',
    background: '#F5F5F6',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#D0D0D6',
    line: '#E4E4E8',
    accent: '#D90429',
    accentStrong: '#A4031F',
    accentBg: '#FFF0F2',
    /** Text and spinners on an accent button. */
    onAccent: '#FFFFFF',
    night: '#111115',
    onNight: '#F5F5F6',
    onNight2: '#C4C4CC',
    ok: '#0B7A55',
    okBg: '#E6F4EE',
    warn: '#9A5B00',
    warnBg: '#FBF1DF',
  },
  dark: {
    text: '#F4F4F8',
    textSecondary: '#B4B4C4',
    textTertiary: '#7A7A8E',
    background: '#0A0A0F',
    backgroundElement: '#14141B',
    backgroundSelected: '#343441',
    line: '#26262F',
    accent: '#FF4D6A',
    accentStrong: '#FF8098',
    accentBg: '#2E0F16',
    onAccent: '#1A0308',
    night: '#000000',
    onNight: '#F4F4F8',
    onNight2: '#B4B4C4',
    ok: '#34D399',
    okBg: '#0D2A20',
    warn: '#FBBF24',
    warnBg: '#2E2308',
  },
} as const;

/** docs/design.md: cards 24, fields 16, buttons and chips a pill. */
export const Radius = {
  card: 24,
  field: 16,
  control: 999,
} as const;

/** The smallest a finger (in a glove) can reliably hit; buttons are taller. */
export const TAP = 44;
export const BUTTON_HEIGHT = 52;

/**
 * Archivo as four static faces (assets/fonts/README.md). One family per
 * face, so iOS and Android never have to pick a weight or width from a
 * variable font, which they do differently.
 */
export const FONT_FILES = {
  'Archivo-Regular': require('../../assets/fonts/Archivo-Regular.ttf'),
  'Archivo-Medium': require('../../assets/fonts/Archivo-Medium.ttf'),
  'Archivo-SemiBold': require('../../assets/fonts/Archivo-SemiBold.ttf'),
  'Archivo-Expanded-Medium': require('../../assets/fonts/Archivo-Expanded-Medium.ttf'),
} as const;

export const FontFamily = {
  regular: 'Archivo-Regular',
  medium: 'Archivo-Medium',
  semibold: 'Archivo-SemiBold',
  /** Headings: width 125, weight 500, like the panel's headings. */
  display: 'Archivo-Expanded-Medium',
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
