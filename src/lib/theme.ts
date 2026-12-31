import { type PackType, type BadgeShape, type UiThemeId } from '@/store/useShowcaseStore';

export interface UiThemeMeta {
  id: UiThemeId;
  label: string;
  subtitle: string;
  swatchBg: string;
  swatchAccent: string;
  swatchBorder: string;
}

export const UI_THEME_META: ReadonlyArray<UiThemeMeta> = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    subtitle: 'Dark glass & bronze',
    swatchBg: '#131318',
    swatchAccent: '#c9a96e',
    swatchBorder: 'rgba(201,169,110,0.45)',
  },
  {
    id: 'historic',
    label: 'Historic',
    subtitle: 'Stone, timber & iron',
    swatchBg: '#26201a',
    swatchAccent: '#d49b54',
    swatchBorder: 'rgba(212,155,84,0.55)',
  },
  {
    id: 'neon',
    label: 'Neon',
    subtitle: 'Cyber cyan & magenta',
    swatchBg: '#090d1e',
    swatchAccent: '#22d3ee',
    swatchBorder: 'rgba(34,211,238,0.65)',
  },
  {
    id: 'classic',
    label: 'Classic Loot',
    subtitle: 'Pure black & bone',
    swatchBg: '#000000',
    swatchAccent: '#f5f5f0',
    swatchBorder: 'rgba(245,245,240,0.55)',
  },
  {
    id: 'parchment',
    label: 'Parchment',
    subtitle: 'Vellum & sepia ink',
    swatchBg: '#f3ead7',
    swatchAccent: '#8c3b2b',
    swatchBorder: 'rgba(108,78,44,0.5)',
  },
];

export interface PackThemeTokens {
  text: string;
  textMuted: string;
  border: string;
  borderMuted: string;
  bgMuted: string;
  btn: string;
  ring: string;
  chipActive: string;
  icon: string;
  badge: string;
  stepperBtn: string;
  maxBtn: string;
}

export interface TierThemeTokens {
  label: string;
  active: string;
  muted: string;
  glow: string;
  text: string;
  border: string;
  bgSubtle: string;
  stroke: string;
  glowColor: string;
  ring: string;
}

export interface ShapeThemeTokens {
  label: string;
  iconClass: string;
}

/**
 * Composite UI themes for pack variants (Gacha shrine, Depot, inventory cards).
 */
export const PACK_THEMES: Record<PackType, PackThemeTokens> = {
  explorer: {
    text: 'text-emerald-400',
    textMuted: 'text-emerald-300/75',
    border: 'border-emerald-500',
    borderMuted: 'border-emerald-900/60',
    bgMuted: 'bg-emerald-950/20',
    btn: 'ui-keep-dark bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/60 hover:shadow-emerald-500/20',
    ring: 'ring-emerald-500/30',
    chipActive: 'ui-keep-dark border-emerald-500 text-emerald-300 bg-emerald-950/60 ring-1 ring-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.2)]',
    icon: 'text-emerald-400',
    badge: 'ui-keep-dark text-emerald-400 bg-emerald-950/80 border-emerald-800',
    stepperBtn: 'ui-keep-dark border-emerald-700/60 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/60 hover:border-emerald-400 hover:text-white hover:shadow-[0_0_12px_rgba(16,185,129,0.3)]',
    maxBtn: 'border-emerald-500 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500 hover:text-white hover:shadow-[0_0_16px_rgba(16,185,129,0.4)]',
  },
  adventurer: {
    text: 'text-blue-400',
    textMuted: 'text-blue-300/75',
    border: 'border-blue-500',
    borderMuted: 'border-blue-900/60',
    bgMuted: 'bg-blue-950/20',
    btn: 'ui-keep-dark bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-950/60 hover:shadow-blue-500/20',
    ring: 'ring-blue-500/30',
    chipActive: 'ui-keep-dark border-blue-500 text-blue-300 bg-blue-950/60 ring-1 ring-blue-500/40 shadow-[0_0_10px_rgba(59,130,246,0.2)]',
    icon: 'text-blue-400',
    badge: 'ui-keep-dark text-blue-400 bg-blue-950/80 border-blue-800',
    stepperBtn: 'ui-keep-dark border-blue-700/60 bg-blue-950/40 text-blue-300 hover:bg-blue-900/60 hover:border-blue-400 hover:text-white hover:shadow-[0_0_12px_rgba(59,130,246,0.3)]',
    maxBtn: 'border-blue-500 bg-blue-500/20 text-blue-200 hover:bg-blue-500 hover:text-white hover:shadow-[0_0_16px_rgba(59,130,246,0.4)]',
  },
  degen: {
    text: 'text-purple-400',
    textMuted: 'text-purple-300/75',
    border: 'border-purple-500',
    borderMuted: 'border-purple-900/60',
    bgMuted: 'bg-purple-950/20',
    btn: 'ui-keep-dark bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-950/60 hover:shadow-purple-500/20',
    ring: 'ring-purple-500/30',
    chipActive: 'ui-keep-dark border-purple-500 text-purple-300 bg-purple-950/60 ring-1 ring-purple-500/40 shadow-[0_0_10px_rgba(168,85,247,0.2)]',
    icon: 'text-purple-400',
    badge: 'ui-keep-dark text-purple-400 bg-purple-950/80 border-purple-800',
    stepperBtn: 'ui-keep-dark border-purple-700/60 bg-purple-950/40 text-purple-300 hover:bg-purple-900/60 hover:border-purple-400 hover:text-white hover:shadow-[0_0_12px_rgba(168,85,247,0.3)]',
    maxBtn: 'border-purple-500 bg-purple-500/20 text-purple-200 hover:bg-purple-500 hover:text-white hover:shadow-[0_0_16px_rgba(168,85,247,0.4)]',
  },
};

/**
 * Composite UI themes for badge rarity tiers (T1 Legendary through T5 Common).
 */
export const TIER_THEMES: Record<number, TierThemeTokens> = {
  1: {
    label: 'Legendary',
    active: 'text-yellow-400 border-yellow-400/50 bg-yellow-400/10 shadow-yellow-400/20',
    muted: 'text-yellow-400/60 border-yellow-500/25 bg-yellow-950/15 shadow-none',
    glow: 'shadow-[0_0_20px_rgba(250,204,21,0.35)]',
    text: 'text-yellow-400',
    border: 'border-yellow-400/50',
    bgSubtle: 'bg-yellow-400/10',
    stroke: '#facc15',
    glowColor: 'rgba(250, 204, 21, 0.45)',
    ring: 'border-yellow-500/60 ring-yellow-500/30',
  },
  2: {
    label: 'Epic',
    active: 'text-purple-400 border-purple-400/50 bg-purple-400/10 shadow-purple-400/20',
    muted: 'text-purple-400/60 border-purple-500/25 bg-purple-950/15 shadow-none',
    glow: 'shadow-[0_0_20px_rgba(192,132,252,0.35)]',
    text: 'text-purple-400',
    border: 'border-purple-400/50',
    bgSubtle: 'bg-purple-400/10',
    stroke: '#c084fc',
    glowColor: 'rgba(192, 132, 252, 0.45)',
    ring: 'border-purple-500/60 ring-purple-500/30',
  },
  3: {
    label: 'Rare',
    active: 'text-blue-400 border-blue-400/50 bg-blue-400/10 shadow-blue-400/20',
    muted: 'text-blue-400/60 border-blue-500/25 bg-blue-950/15 shadow-none',
    glow: 'shadow-[0_0_20px_rgba(96,165,250,0.35)]',
    text: 'text-blue-400',
    border: 'border-blue-400/50',
    bgSubtle: 'bg-blue-400/10',
    stroke: '#60a5fa',
    glowColor: 'rgba(96, 165, 250, 0.45)',
    ring: 'border-blue-500/60 ring-blue-500/30',
  },
  4: {
    label: 'Uncommon',
    active: 'text-emerald-400 border-emerald-400/50 bg-emerald-400/10 shadow-emerald-400/20',
    muted: 'text-emerald-400/60 border-emerald-500/25 bg-emerald-950/15 shadow-none',
    glow: 'shadow-[0_0_20px_rgba(52,211,153,0.35)]',
    text: 'text-emerald-400',
    border: 'border-emerald-400/50',
    bgSubtle: 'bg-emerald-400/10',
    stroke: '#34d399',
    glowColor: 'rgba(52, 211, 153, 0.45)',
    ring: 'border-emerald-500/60 ring-emerald-500/30',
  },
  5: {
    label: 'Common',
    active: 'text-neutral-400 border-neutral-700 bg-neutral-800/50 shadow-none',
    muted: 'text-neutral-500 border-neutral-800/80 bg-neutral-950/40 shadow-none',
    glow: 'shadow-none',
    text: 'text-neutral-400',
    border: 'border-neutral-700',
    bgSubtle: 'bg-neutral-800/50',
    stroke: '#a3a3a3',
    glowColor: 'rgba(163, 163, 163, 0.35)',
    ring: 'border-neutral-600/60 ring-neutral-500/20',
  },
};

export const SHAPE_THEMES: Record<BadgeShape, ShapeThemeTokens> = {
  circle: { label: 'Circle', iconClass: 'w-8 h-8 mb-2 opacity-80' },
  square: { label: 'Square', iconClass: 'w-8 h-8 mb-2 opacity-80' },
  triangle: { label: 'Triangle', iconClass: 'w-8 h-8 mb-2 opacity-80' },
  hexagon: { label: 'Hexagon', iconClass: 'w-8 h-8 mb-2 opacity-80' },
  wildcard: { label: 'Wildcard', iconClass: 'w-8 h-8 mb-2 fill-current opacity-90 animate-pulse' },
};

export const getTierTheme = (tier: number): TierThemeTokens => {
  return TIER_THEMES[tier] || TIER_THEMES[5];
};

export const getPackTheme = (pack: PackType): PackThemeTokens => {
  return PACK_THEMES[pack] || PACK_THEMES.explorer;
};

export interface PackVisualTheme {
  title: string;
  gradient: string;
  accent: string;
  accentSoft: string;
  glow: string;
  fissureGlow: string;
  fissureCore: string;
  badge: string;
}

export const PACK_VISUAL_THEMES: Record<PackType, PackVisualTheme> = {
  explorer: {
    title: 'Explorer',
    gradient: 'from-emerald-950 via-emerald-800/95 to-teal-950',
    accent: '#10b981',
    accentSoft: 'rgba(16, 185, 129, 0.25)',
    glow: 'rgba(16, 185, 129, 0.4)',
    fissureGlow: '#10b981',
    fissureCore: '#d1fae5',
    badge: 'ui-keep-dark text-emerald-300 bg-emerald-950/95 border-emerald-600/80',
  },
  adventurer: {
    title: 'Adventurer',
    gradient: 'from-blue-950 via-blue-800/95 to-indigo-950',
    accent: '#3b82f6',
    accentSoft: 'rgba(59, 130, 246, 0.25)',
    glow: 'rgba(59, 130, 246, 0.4)',
    fissureGlow: '#3b82f6',
    fissureCore: '#e0f2fe',
    badge: 'ui-keep-dark text-blue-300 bg-blue-950/95 border-blue-600/80',
  },
  degen: {
    title: 'Degen',
    gradient: 'from-purple-950 via-purple-800/95 to-fuchsia-950',
    accent: '#a855f7',
    accentSoft: 'rgba(168, 85, 247, 0.28)',
    glow: 'rgba(168, 85, 247, 0.42)',
    fissureGlow: '#a855f7',
    fissureCore: '#fae8ff',
    badge: 'ui-keep-dark text-purple-300 bg-purple-950/95 border-purple-600/80',
  },
};

/* ============================================================================
 * Obsidian Reliquary Design System (Tier 2 Semantic Registries)
 * ============================================================================ */

export type WorkbenchMood = 'showcase' | 'forge' | 'gacha' | 'trade' | 'rewards' | 'packs';

export interface WorkbenchMoodTokens {
  ambientGlow: string;
  accentBorder: string;
  accentText: string;
  badgeClass: string;
}

export const SURFACE_THEMES = {
  backdrop: 'reliquary-backdrop text-ivory',
  panel: 'reliquary-panel rounded-2xl',
  panelCompact: 'reliquary-panel rounded-xl',
  hudBar: 'reliquary-hud rounded-2xl backdrop-blur-md',
  well: 'reliquary-well rounded-xl',
  socketEmpty: 'reliquary-well ui-socket-empty rounded-xl transition-colors',
  pillRecessed: 'ui-pill-recessed rounded-xl',
  modalShell: 'reliquary-panel ui-modal-shell rounded-2xl',
  divider: 'reliquary-divider w-full',
} as const;

export const CONTROL_THEMES = {
  tabRail: 'reliquary-well ui-tab-rail rounded-xl p-1 gap-1',
  tabActive: 'ui-tab-active font-semibold cursor-default',
  tabInactive: 'ui-tab-inactive',
  chipIdle: 'ui-chip-idle',
  chipActive: 'ui-chip-active',
  ctaGlossyEmerald:
    'ui-keep-dark relative overflow-hidden border border-emerald-400/70 bg-gradient-to-b from-emerald-600/90 via-emerald-700/90 to-emerald-950/95 hover:from-emerald-500/95 hover:to-emerald-900/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_18px_rgba(16,185,129,0.28)]',
  ctaGlossyAmber:
    'ui-keep-dark relative overflow-hidden border border-amber-400/75 bg-gradient-to-b from-amber-500/90 via-amber-700/90 to-amber-950/95 hover:from-amber-400/95 hover:to-amber-900/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_18px_rgba(245,158,11,0.3)]',
  ctaGlossyPurple:
    'ui-keep-dark relative overflow-hidden border border-purple-400/80 bg-gradient-to-b from-purple-700/75 via-purple-900/75 to-purple-950/90 hover:from-purple-600/80 hover:to-purple-900/90 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_0_20px_rgba(168,85,247,0.38)]',
  ctaSecondary: 'ui-btn-secondary bg-transparent text-ivory hover:bg-transparent hover:text-ivory',
  ctaDisabled:
    'ui-cta-disabled bg-white/5 border border-white/10 text-neutral-400/60 hover:bg-white/5 hover:text-neutral-400/60 cursor-not-allowed shadow-none',
  dismissBtn:
    'ui-keep-dark w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-red-900/60 bg-red-950/40 text-red-300 hover:border-red-600 hover:bg-red-900/60 hover:text-white flex items-center justify-center shrink-0 aspect-square transition-colors cursor-pointer',
  alertPill:
    'ui-keep-dark min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-neutral-950 font-mono text-[10px] font-extrabold flex items-center justify-center leading-none shadow-md',
  stackPill:
    'ui-keep-dark ui-stack-pill font-mono text-[10px] font-bold rounded-full px-1.5 py-0.5 leading-none',
  tutorialHighlight: 'tutorial-spotlight-ring',
} as const;

export const TYPOGRAPHY_THEMES = {
  brandTitle: 'font-display font-semibold tracking-normal text-ivory leading-tight',
  sectionTitle: 'font-display font-semibold tracking-normal text-ivory leading-snug',
  cardTitle: 'font-display font-medium tracking-normal text-ivory leading-snug',
  uiLabel: 'font-sans font-medium tracking-normal text-neutral-200',
  microLabel: 'font-sans text-[11px] font-semibold tracking-normal text-neutral-400',
  numericValue: 'font-mono font-bold tabular-nums tracking-normal',
} as const;

export const WORKBENCH_MOODS: Record<WorkbenchMood, WorkbenchMoodTokens> = {
  showcase: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 25%, rgba(16, 185, 129, 0.12), transparent 72%)',
    accentBorder: 'border-emerald-500/30',
    accentText: 'text-emerald-300',
    badgeClass: 'border-emerald-500/40 bg-emerald-950/55 text-emerald-300',
  },
  forge: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 35%, rgba(245, 158, 11, 0.13), transparent 72%)',
    accentBorder: 'border-amber-500/35',
    accentText: 'text-amber-300',
    badgeClass: 'border-amber-500/40 bg-amber-950/55 text-amber-300',
  },
  gacha: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 30%, rgba(168, 85, 247, 0.13), transparent 72%)',
    accentBorder: 'border-purple-500/35',
    accentText: 'text-purple-300',
    badgeClass: 'border-purple-500/40 bg-purple-950/55 text-purple-300',
  },
  trade: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 30%, rgba(56, 189, 248, 0.12), transparent 72%)',
    accentBorder: 'border-sky-500/35',
    accentText: 'text-sky-300',
    badgeClass: 'border-sky-500/40 bg-sky-950/55 text-sky-300',
  },
  rewards: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 25%, rgba(201, 169, 110, 0.14), transparent 72%)',
    accentBorder: 'border-bronze-bright/40',
    accentText: 'text-bronze-bright',
    badgeClass: 'border-bronze-bright/45 bg-bronze-dim/50 text-ivory',
  },
  packs: {
    ambientGlow: 'radial-gradient(ellipse 70% 55% at 50% 30%, rgba(59, 130, 246, 0.11), transparent 72%)',
    accentBorder: 'border-blue-500/30',
    accentText: 'text-blue-300',
    badgeClass: 'border-blue-500/40 bg-blue-950/55 text-blue-300',
  },
};

export const getWorkbenchMood = (mood: WorkbenchMood): WorkbenchMoodTokens => {
  return WORKBENCH_MOODS[mood] || WORKBENCH_MOODS.showcase;
};