/**
 * Design tokens: the ONLY place colours, type and spacing are defined.
 * Every screen (and every micro-frontend team) builds from these, so the app looks like one product.
 *
 * Palette: soft lavender mist -> peach blush canvas, white glass cards, ink for text and primary
 * actions, and ONE signal orange reserved for "needs your attention" (delays, your seat, live changes).
 */
export const colors = {
  // canvas
  mist: '#EEF0FA',
  haze: '#E9EEFB',
  blush: '#F8ECE6',
  // surfaces
  card: 'rgba(255,255,255,0.84)',
  cardSolid: '#FFFFFF',
  cardEdge: 'rgba(255,255,255,0.95)',
  muted: '#F1F3F8',
  line: '#E6E8F0',
  lineStrong: '#D5DCE8',
  // text
  ink: '#14161B',
  inkSoft: '#5E6472',
  inkFaint: '#9AA0AD',
  onInk: '#FFFFFF',
  // roles
  accent: '#FF6B3D',
  accentSoft: '#FFE9E0',
  accentInk: '#B5401A',
  sky: '#DCE8FA',
  skySoft: '#EEF4FD',
  skyInk: '#1F4F8F',
  success: '#1F9D6B',
  successSoft: '#E4F5EC',
  successInk: '#16704D',
  warning: '#E8A33D',
  warningSoft: '#FFF3DD',
  warningInk: '#8A5A12',
  danger: '#E5484D',
  dangerSoft: '#FDECEC',
  dangerInk: '#A12A2E',
  // seat map
  seatOpen: '#FFFFFF',
  seatEdge: '#CBD3E1',
  seatTaken: '#C9D0DC',
  seatHeld: '#EEF1F6',
  cabin: '#F6F8FC',
  cabinEdge: '#DCE3F0',
};

export const canvasGradient = {
  colors: ['#EEF0FA', '#E9EEFB', '#F2EDF5', '#F8ECE6'],
  locations: [0, 0.45, 0.78, 1],
};

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

// Inter type scale. Tight negative tracking on large sizes, like the reference.
export const type = {
  display: { fontFamily: font.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.9 },
  title: { fontFamily: font.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.4 },
  heading: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -0.2 },
  body: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  bodyStrong: { fontFamily: font.medium, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
  micro: { fontFamily: font.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
};

export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };
export const space = (n) => n * 4; // 4-point grid

export const shadow = {
  card: { boxShadow: '0 10px 30px rgba(20, 22, 27, 0.06), 0 1px 2px rgba(20, 22, 27, 0.04)' },
  float: { boxShadow: '0 16px 40px rgba(20, 22, 27, 0.12), 0 2px 6px rgba(20, 22, 27, 0.06)' },
};

// Flight status -> chip tone + words. Orange means "this affects you".
export const flightStatus = {
  ON_TIME: { tone: 'success', label: 'On time' },
  DELAYED: { tone: 'accent', label: 'Delayed' },
  BOARDING: { tone: 'sky', label: 'Boarding' },
  DEPARTED: { tone: 'muted', label: 'Departed' },
  CANCELLED: { tone: 'danger', label: 'Cancelled' },
};
