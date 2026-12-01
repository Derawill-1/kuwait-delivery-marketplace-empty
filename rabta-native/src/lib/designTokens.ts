/**
 * RABTA native design tokens.
 * Keep these values aligned with src/design-system/tokens.css.
 * Route-line identity: deep teal + saffron, neutral surfaces, semantic status colors.
 */
export const RABTA_COLORS = {
  primary: '#0A6C74',
  primaryPressed: '#07565D',
  accent: '#F5A524',
  accentPressed: '#D98C08',
  onAccent: '#352300',
  light: {
    background: '#F7F9F8',
    surface: '#FFFFFF',
    surfaceContainer: '#EFF3F2',
    text: '#14262A',
    muted: '#64746A',
    outline: '#DCE5E0',
  },
  dark: {
    background: '#0E191A',
    surface: '#172729',
    surfaceContainer: '#203436',
    text: '#EAF1F1',
    muted: '#A7B7B7',
    outline: '#3C5557',
  },
  semantic: {
    success: '#23865A',
    warning: '#A86B08',
    error: '#B3261E',
    info: '#2457A6',
  },
  activeTask: {
    background: '#EAF2FF',
    border: '#8DB5F2',
    text: '#174A91',
  },
} as const;

export const RABTA_SPACING = {
  half: 4,
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 40,
  xxl: 48,
} as const;

export const RABTA_RADIUS = {
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 28,
  full: 9999,
} as const;

export const RABTA_TYPOGRAPHY = {
  latin: 'Roboto',
  arabic: 'Noto Sans Arabic',
  body: 14,
  bodyLarge: 16,
  label: 12,
  title: 18,
  headline: 24,
} as const;
