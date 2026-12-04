/**
 * Bayana's design tokens: every colour, size and font the screens use lives here (spec §9).
 * Screens read colours through useTheme() so light/dark both work; never hard-code a colour in a screen.
 */
export const MAROON = '#6b0f2e';
export const GOLD = '#f2a900';

export const light = {
  /** Warm light background (spec #FBF7F4); cards (panel) are white on it. */
  bg: '#fbf7f4',
  panel: '#ffffff',
  ink: '#1d0d14',
  mut: '#6a535d',
  line: '#ecdfe2',
  rail: MAROON,
  /** Primary buttons/switches. Same as rail in light; brighter in dark so it stands out on the dark ground. */
  primary: MAROON,
  /** Chart bars (validated: lightness band + >=3:1 vs panel). */
  chart: '#a8264f',
  onRail: '#ffffff',
  /** Thin lines and inactive labels on the maroon rail (tab bar, header chips). */
  railLine: 'rgba(255,255,255,0.12)',
  railMuted: 'rgba(255,255,255,0.82)',
  railChip: 'rgba(255,255,255,0.14)',
  railBadge: 'rgba(255,255,255,0.9)',
  /** Text on coloured chips (crew clash red, event maroon). */
  onChip: '#ffffff',
  gold: GOLD,
  onGold: '#2a0a14',
  goldText: '#8a5d00',
  goldBg: '#fff3d1',
  red: '#c0262d',
  redBg: '#fde8e8',
  green: '#1d7447',
  greenBg: '#e6f5ec',
  wa: '#1f9d55',
  onWa: '#ffffff',
  /** Dimmed background behind sheets and dialogs. */
  scrim: 'rgba(20,5,10,0.55)',
  /** QR codes stay black on white in both themes (scanners need it). */
  qrBg: '#ffffff',
  qrInk: '#000000',
};

export type Colors = typeof light;

export const dark: Colors = {
  bg: '#170910',
  panel: '#221119',
  ink: '#f6ebe8',
  mut: '#b7a1aa',
  line: '#3b2330',
  rail: '#2b0a18',
  primary: '#a3224f',
  chart: '#d6456f',
  onRail: '#ffffff',
  railLine: 'rgba(255,255,255,0.12)',
  railMuted: 'rgba(255,255,255,0.82)',
  railChip: 'rgba(255,255,255,0.14)',
  railBadge: 'rgba(255,255,255,0.9)',
  onChip: '#ffffff',
  gold: GOLD,
  onGold: '#2a0a14',
  goldText: '#ffc94d',
  goldBg: '#3a2c08',
  red: '#ff7575',
  redBg: '#3d1218',
  green: '#62d69c',
  greenBg: '#10301f',
  wa: '#1f9d55',
  onWa: '#ffffff',
  scrim: 'rgba(0,0,0,0.6)',
  qrBg: '#ffffff',
  qrInk: '#000000',
};

/** Android picks font weight by family name, not fontWeight, so each weight is its own family. */
export const fonts = {
  title: 'RozhaOne_400Regular',
  regular: 'Mukta_400Regular',
  semibold: 'Mukta_600SemiBold',
  bold: 'Mukta_700Bold',
};

/** 8 pt grid. */
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

/** Type scale: body 16–17, titles 22–28. */
export const type = { small: 14, body: 16, bodyLg: 17, title: 22, titleLg: 28 } as const;

export const radius = { sm: 8, md: 12, lg: 16 } as const;

/** Minimum touch target (dp). */
export const TOUCH = 48;
