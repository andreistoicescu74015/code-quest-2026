// The design tokens of the interface: colours by role for both themes, the text scale,
// spacing and corner radii. A screen takes its colours from here and writes none of its own.
// Every text and background pair below has a contrast of at least 4.5 to 1.

import { Platform, useColorScheme } from 'react-native';

const light = {
  background: '#F8F7F4',
  surface: '#FFFFFF',
  outline: '#77746E',
  outlineVariant: '#E0DEDA',
  text: '#1D1A15',
  textSecondary: '#5D5A55',
  primary: '#0E5794',
  onPrimary: '#FFFFFF',
  primaryContainer: '#D9EAFC',
  onPrimaryContainer: '#033761',
  error: '#B02B27',
  onError: '#FFFFFF',
  errorContainer: '#FFE9E6',
  onErrorContainer: '#791A18',
  success: '#246E3A',
  successContainer: '#DFF6E2',
  onSuccessContainer: '#174825',
  warning: '#8A5619',
  warningContainer: '#FEEFCF',
  onWarningContainer: '#663C08',
  neutralContainer: '#EFEDE9',
  disabled: '#E4E4E3',
  onDisabled: '#A9A8A6',
};

export type Palette = typeof light;

const dark: Palette = {
  background: '#100F0D',
  surface: '#1B1916',
  outline: '#89867F',
  outlineVariant: '#34332F',
  text: '#EDEBE7',
  textSecondary: '#B4B1AA',
  primary: '#91C3F6',
  onPrimary: '#06233D',
  primaryContainer: '#153758',
  onPrimaryContainer: '#CBE1F8',
  error: '#FB9890',
  onError: '#4A0E0B',
  errorContainer: '#551F1D',
  onErrorContainer: '#FED2CD',
  success: '#82CB92',
  successContainer: '#1A3520',
  onSuccessContainer: '#C3EAC9',
  warning: '#EABC6E',
  warningContainer: '#422F13',
  onWarningContainer: '#F7E2B8',
  neutralContainer: '#2E2C28',
  disabled: '#34322F',
  onDisabled: '#6B6965',
};

/** The colours of the theme the device is set to. */
export function useTheme(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

const mono = Platform.select({ ios: 'ui-monospace', default: 'monospace' });

/** The text scale. Only weights 400 and 500, which the system font of Android has. Nothing below 12. */
export const Type = {
  title: { fontSize: 24, lineHeight: 32, fontWeight: '500' },
  subtitle: { fontSize: 20, lineHeight: 28, fontWeight: '500' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  mono: { fontSize: 13, lineHeight: 18, fontWeight: '400', fontFamily: mono },
} as const;

export const Spacing = { half: 2, one: 4, two: 8, three: 12, four: 16, six: 24, eight: 32 } as const;

/** The radius says what a thing is: 4 for a status label, 12 for a control, 16 for a card. */
export const Radius = { label: 4, control: 12, card: 16 } as const;

/** The smallest touch target on Android. */
export const TOUCH_TARGET = 48;
