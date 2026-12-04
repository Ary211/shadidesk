/** Colours from the prototype's CSS (light-dark pairs). */
export const MAROON = '#6b0f2e';
export const GOLD = '#f2a900';

export const light = {
  bg: '#ffffff',
  panel: '#faf5f2',
  ink: '#1d0d14',
  mut: '#6a535d',
  line: '#ecdfe2',
  rail: MAROON,
  /** Primary buttons/switches. Same as rail in light; brighter in dark so it stands out on the dark ground. */
  primary: MAROON,
  /** Chart bars (validated: lightness band + >=3:1 vs panel). */
  chart: '#a8264f',
  onRail: '#ffffff',
  gold: GOLD,
  onGold: '#2a0a14',
  goldText: '#8a5d00',
  goldBg: '#fff3d1',
  red: '#c0262d',
  redBg: '#fde8e8',
  green: '#1d7447',
  greenBg: '#e6f5ec',
  wa: '#1f9d55',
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
  gold: GOLD,
  onGold: '#2a0a14',
  goldText: '#ffc94d',
  goldBg: '#3a2c08',
  red: '#ff7575',
  redBg: '#3d1218',
  green: '#62d69c',
  greenBg: '#10301f',
  wa: '#1f9d55',
};

/** Android picks font weight by family name, not fontWeight, so each weight is its own family. */
export const fonts = {
  title: 'RozhaOne_400Regular',
  regular: 'Mukta_400Regular',
  semibold: 'Mukta_600SemiBold',
  bold: 'Mukta_700Bold',
};

/** Minimum touch target (dp). */
export const TOUCH = 48;
