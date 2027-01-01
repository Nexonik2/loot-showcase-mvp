// src/store/useShowcaseStore.ts

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useQuestStore } from "./useQuestStore";
import { useFeedStore } from './useFeedStore';
import { calculateShowcaseTotalYield } from "@/lib/inscriptionYield";

export type PackType = 'explorer' | 'adventurer' | 'degen';
export type BadgeShape = 'circle' | 'square' | 'triangle' | 'hexagon' | 'wildcard';
export type HelpTipId = 'showcase' | 'forge' | 'gacha' | 'trade';
export type GachaDelayCurve = 'linear' | 'increasing' | 'decreasing';
export type GachaOpeningMode = 'auto' | 'step';
export type GachaFxPreview = 'natural' | 'epic' | 'wildcard';
export type UiThemeId = 'obsidian' | 'historic' | 'neon' | 'classic' | 'parchment';

export interface TutorialProgress {
  claimedInk: boolean;
  boughtPack: boolean;
  openedPack: boolean;
  inscribedBadge: boolean;
  forgedBadge: boolean;
}

export const DEFAULT_TUTORIAL_PROGRESS: TutorialProgress = {
  claimedInk: false,
  boughtPack: false,
  openedPack: false,
  inscribedBadge: false,
  forgedBadge: false,
};

export type TutorialStepId = keyof TutorialProgress;

export const TUTORIAL_STEP_ORDER: ReadonlyArray<TutorialStepId> = [
  'claimedInk',
  'boughtPack',
  'openedPack',
  'forgedBadge',
  'inscribedBadge',
];

export const TUTORIAL_REWARDS = {
  claimedInk: 25,
  boughtPack: 25,
  openedPack: 25,
  forgedBadge: 50,
  inscribedBadge: 25,
  completion: 250,
} as const;

export function getActiveTutorialStep(
  tutorialDismissed: boolean,
  tutorialProgress?: Partial<TutorialProgress>
): TutorialStepId | null {
  if (tutorialDismissed) return null;
  const progress = { ...DEFAULT_TUTORIAL_PROGRESS, ...tutorialProgress };
  return TUTORIAL_STEP_ORDER.find((key) => !progress[key]) ?? null;
}

export interface Badge {
  id: string;
  projectId: string;
  shape: BadgeShape;
  tier: number;
}

export const INSCRIBE_SETTINGS = {
  calculateCost: (tier: number): number => Math.max(0, 10 * (6 - tier)),
} as const;

/**
 * Season-week rolling streak (matches Cairo `types.cairo::compute_next_season_week_streak`).
 * Week 1 = Days 1..7, Week 2 = Days 8..14, etc.
 */
export function computeNextSeasonWeekStreak(
  currentStreak: number,
  lastClaimDay: number,
  currentDay: number
): number {
  if (lastClaimDay <= 0) {
    return 1;
  }
  const prevWeek = Math.floor((lastClaimDay - 1) / 7);
  const curWeek = Math.floor((currentDay - 1) / 7);
  if (curWeek !== prevWeek || currentStreak >= 7) {
    return 1;
  }
  return currentStreak + 1;
}

export const FORGE_SETTINGS = {
  BASE_COST: 100,
  COST_MULTIPLIER: 1.1,
} as const;

export const LOOT_PROJECTS = [
  'realms',
  'treasure',
  'dope wars',
  'adventure gold',
  'bibliotheca',
  'genesis project',
  'the crypt',
  'loot dungeon',
  'banners',
  'loot survivor',
  'loot characters',
  'explorers',
  'hyperloot',
  'ability score',
  'loot alliance',
  'lootwatcher',
] as const;
export const STANDARD_SHAPES: BadgeShape[] = ['circle', 'square', 'triangle', 'hexagon'];

export const getForgeCost = (sourceTier: number) => {
  return FORGE_SETTINGS.BASE_COST * FORGE_SETTINGS.COST_MULTIPLIER * (5 - sourceTier);
};

export const BASE_FAUCET_INK = 300;
export const HOLDER_MULT_CAP_BPS = 20000;
export const LATE_CATCHUP_STEP_BPS = 500;
export const LATE_CATCHUP_CAP_BPS = 10000;
export const LATE_CATCHUP_WARMUP_CHECKINS = 2;
export const LATE_CATCHUP_DURATION_CHECKINS = 10;
export const LATE_CATCHUP_TOTAL_CAP_BPS = 20000;

/**
 * Mirrors Cairo `types.cairo::compute_effective_faucet_holder_bps` (`CATCHUP_WARMUP_BOUNDED`).
 */
export function computeEffectiveFaucetHolderBps(
  holderBps: number,
  firstClaimDay: number,
  checkinsAfter: number
): number {
  const base = Math.max(10000, holderBps || 10000);
  if (
    firstClaimDay <= 1 ||
    checkinsAfter < LATE_CATCHUP_WARMUP_CHECKINS ||
    checkinsAfter >= LATE_CATCHUP_WARMUP_CHECKINS + LATE_CATCHUP_DURATION_CHECKINS
  ) {
    return base;
  }
  const steps = firstClaimDay - 1;
  const bonus = Math.min(LATE_CATCHUP_CAP_BPS, steps * LATE_CATCHUP_STEP_BPS);
  const ceiling = Math.max(base, LATE_CATCHUP_TOTAL_CAP_BPS);
  return Math.min(ceiling, base + bonus);
}

export const PACK_CONFIGS: Record<PackType, {
  id: PackType;
  name: string;
  cost: number;
  description: string;
  odds: Record<number, number>;
  affiliationType?: 'shape' | 'project';
  biasPct: number;
  wildcardPct: number;
}> = {
  explorer: {
    id: 'explorer',
    name: 'Explorer Pack',
    cost: 200,
    description: 'Baseline pack weighted toward targeted forge crafting.',
    odds: { 5: 65, 4: 35, 3: 0, 2: 0, 1: 0 },
    affiliationType: 'shape',
    biasPct: 80,
    wildcardPct: 5,
  },
  adventurer: {
    id: 'adventurer',
    name: 'Adventurer Pack',
    cost: 400,
    description: 'Mid-tier pack with boosted wildcards and soft project bias.',
    odds: { 5: 49, 4: 35, 3: 14, 2: 2, 1: 0 },
    affiliationType: 'project',
    biasPct: 15,
    wildcardPct: 10,
  },
  degen: {
    id: 'degen',
    name: 'Degen Pack',
    cost: 800,
    description: 'High-cost pack with project alignment and epic roll chances.',
    odds: { 5: 35, 4: 38, 3: 22, 2: 5, 1: 0 },
    affiliationType: 'project',
    biasPct: 45,
    wildcardPct: 5,
  },
};

export const rollTierFromOdds = (odds: Record<number, number>): number => {
  const roll = Math.random() * 100;
  let cumulative = 0;
  const tiers = [5, 4, 3, 2, 1];

  for (const tier of tiers) {
    cumulative += odds[tier] || 0;
    if (roll < cumulative) return tier;
  }
  return 5;
};

const rollProject = (preferredProject?: string, biasProb = 0.45): string => {
  if (
    preferredProject &&
    (LOOT_PROJECTS as readonly string[]).includes(preferredProject)
  ) {
    if (Math.random() < biasProb) {
      return preferredProject;
    }
    const others = LOOT_PROJECTS.filter((p) => p !== preferredProject);
    return others[Math.floor(Math.random() * others.length)];
  }

  return LOOT_PROJECTS[Math.floor(Math.random() * LOOT_PROJECTS.length)];
};

export const rollShape = (targetShape?: BadgeShape, biasProb = 0.8): BadgeShape => {
  if (targetShape && STANDARD_SHAPES.includes(targetShape)) {
    if (Math.random() < biasProb) return targetShape;
    const otherShapes = STANDARD_SHAPES.filter((s) => s !== targetShape);
    return otherShapes[Math.floor(Math.random() * otherShapes.length)];
  }
  return STANDARD_SHAPES[Math.floor(Math.random() * STANDARD_SHAPES.length)];
};

export interface Traits {
  shiny?: boolean;
  [key: string]: unknown;
}

export interface ShowcaseState {
  inkBalance: number;
  currentDay: number;
  lastClaimDay: number;
  firstClaimDay: number;
  totalCheckins: number;
  calendarProgress: number;
  claimedCalendarDays: number[];
  currentStreak: number;
  isDailyFaucetClaimed: boolean;
  claimMultiplierBonus: number;
  holderMultBps: number;
  wildcardTokens: Record<number, number>;
  unopenedPacks: Record<PackType, number>;
  traits: Traits;

  slots: Record<number, Badge | null>;
  badges: Record<string, Badge>;
  gachaOdds: Record<PackType, Record<number, number>>;
  unseenBadgeIds: string[];
  markBadgesAsSeen: (badgeIds: string[]) => void;

  // Contextual Onboarding Tips
  dismissedTips: Record<HelpTipId, boolean>;
  dismissTip: (tipId: HelpTipId) => void;
  resetHelpTips: () => void;

  // Playtester Tutorial Strip
  tutorialDismissed: boolean;
  tutorialProgress: TutorialProgress;
  tutorialStarterProject: string | null;
  tutorialCompletionClaimed: boolean;
  dismissTutorial: () => void;
  resetTutorial: () => void;
  claimTutorialCompletion: () => number;

  // Staged Inscription Pipeline
  stagedSlotId: number | null;
  stagedBadgeId: string | null;
  setStagedSlotId: (slotId: number | null) => void;
  setStagedBadgeId: (badgeId: string | null) => void;
  confirmInscription: () => boolean;
  cancelInscription: () => void;

  // Transient Gacha Unsealing Pacing (DevPanel settings)
  gachaDelayCurve: GachaDelayCurve;
  gachaOpeningMode: GachaOpeningMode;
  gachaFxPreview: GachaFxPreview;
  setGachaDelayCurve: (curve: GachaDelayCurve) => void;
  setGachaOpeningMode: (mode: GachaOpeningMode) => void;
  setGachaFxPreview: (mode: GachaFxPreview) => void;

  // Persisted UI Skin / Theme (DevPanel Settings)
  uiTheme: UiThemeId;
  setUiTheme: (theme: UiThemeId) => void;

  addInk: (amount: number) => void;
  hydrateFromChain: (
    payload: Partial<
      Pick<
        ShowcaseState,
        | 'inkBalance'
        | 'currentDay'
        | 'lastClaimDay'
        | 'firstClaimDay'
        | 'totalCheckins'
        | 'calendarProgress'
        | 'claimedCalendarDays'
        | 'currentStreak'
        | 'isDailyFaucetClaimed'
        | 'claimMultiplierBonus'
        | 'holderMultBps'
        | 'unopenedPacks'
        | 'traits'
        | 'slots'
        | 'badges'
      >
    >,
    opts?: { preserveSelection?: boolean; preserveStableBadges?: boolean }
  ) => void;
  applyOptimisticChainUpdate: (
    updater: (state: ShowcaseState) => Partial<ShowcaseState>
  ) => void;
  claimDailyFaucet: () => number;
  claimCalendarDay: (day: number) => boolean;

  inscribe: (slotId: number, badgeId: string) => void;
  swapShowcaseSlots: (slotA: number, slotB: number) => boolean;
  executeSandboxTradeSwap: (
    offerBadgeId: number,
    offerQty: number,
    takerBadgeId: number,
    wantQty: number
  ) => boolean;
  advanceDay: () => void;
  injectInk: (amount: number) => void;
  resetSlots: () => void;
  resetInventory: () => void;
  forgeBadges: (badgeIdsToBurn: string[], targetTier: number, projectId: string, shape: BadgeShape) => Badge | null;

  buyPacks: (packType: PackType, count: number) => boolean;
  openPacksBatch: (
    packType: PackType,
    count: number,
    affiliation?: { projectId?: string; shape?: BadgeShape }
  ) => Badge[] | null;
  openPack: (cost?: number) => Badge[] | null;
  injectTestBundle: () => void;
}

export const useShowcaseStore = create<ShowcaseState>()(
  persist(
    (set, get) => ({
      inkBalance: 0,
      currentDay: 1,
      lastClaimDay: 0,
      firstClaimDay: 0,
      totalCheckins: 0,
      calendarProgress: 0,
      claimedCalendarDays: [],
      currentStreak: 0,
      isDailyFaucetClaimed: false,
      claimMultiplierBonus: 0,
      holderMultBps: 10000,
      wildcardTokens: { 2: 0, 3: 0, 4: 0 },
      unopenedPacks: { explorer: 0, adventurer: 0, degen: 0 },
      traits: {},
      slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
      badges: {},
      unseenBadgeIds: [],
      dismissedTips: { showcase: false, forge: false, gacha: false, trade: false },
      tutorialDismissed: false,
      tutorialProgress: { ...DEFAULT_TUTORIAL_PROGRESS },
      tutorialStarterProject: null,
      tutorialCompletionClaimed: false,
      gachaOdds: {
        explorer: { ...PACK_CONFIGS.explorer.odds },
        adventurer: { ...PACK_CONFIGS.adventurer.odds },
        degen: { ...PACK_CONFIGS.degen.odds },
      },

      dismissTip: (tipId) =>
        set((state) => ({
          dismissedTips: { ...state.dismissedTips, [tipId]: true },
        })),

      resetHelpTips: () =>
        set({
          dismissedTips: { showcase: false, forge: false, gacha: false, trade: false },
        }),

      dismissTutorial: () => set({ tutorialDismissed: true }),

      resetTutorial: () =>
        set({
          tutorialDismissed: false,
          tutorialProgress: { ...DEFAULT_TUTORIAL_PROGRESS },
          tutorialStarterProject: null,
          tutorialCompletionClaimed: false,
        }),

      claimTutorialCompletion: () => {
        const state = get();
        if (state.tutorialDismissed || state.tutorialCompletionClaimed) return 0;

        const progress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
        if (!TUTORIAL_STEP_ORDER.every((k) => progress[k])) return 0;

        set({
          inkBalance: state.inkBalance + TUTORIAL_REWARDS.completion,
          tutorialCompletionClaimed: true,
          tutorialDismissed: true,
        });

        return TUTORIAL_REWARDS.completion;
      },

      // Transient Staging UI State
      stagedSlotId: null,
      stagedBadgeId: null,

      gachaDelayCurve: 'increasing',
      gachaOpeningMode: 'auto',
      gachaFxPreview: 'natural',

      uiTheme: 'obsidian',
      setUiTheme: (uiTheme) => set({ uiTheme }),

      setGachaDelayCurve: (curve) => set({ gachaDelayCurve: curve }),
      setGachaOpeningMode: (mode) => set({ gachaOpeningMode: mode }),
      setGachaFxPreview: (mode) => set({ gachaFxPreview: mode }),

      setStagedSlotId: (slotId) => {
        set((state) => ({ stagedSlotId: state.stagedSlotId === slotId ? null : slotId }));
      },

      setStagedBadgeId: (badgeId) => {
        set((state) => ({ stagedBadgeId: state.stagedBadgeId === badgeId ? null : badgeId }));
      },

      cancelInscription: () => {
        set({ stagedSlotId: null, stagedBadgeId: null });
      },

      confirmInscription: () => {
        const state = get();
        const { stagedSlotId, stagedBadgeId, badges, inkBalance } = state;
        if (!stagedSlotId || !stagedBadgeId) return false;

        const badge = badges[stagedBadgeId];
        if (!badge) {
          set({ stagedSlotId: null, stagedBadgeId: null });
          return false;
        }

        if (badge.projectId === 'wildcard' || badge.shape === 'wildcard') {
          return false;
        }

        const cost = state.currentDay > 50 ? 0 : INSCRIBE_SETTINGS.calculateCost(badge.tier);
        if (inkBalance < cost) return false;

        state.inscribe(stagedSlotId, stagedBadgeId);
        set({ stagedSlotId: null, stagedBadgeId: null });
        return true;
      },

      addInk: (amount: number) => {
        set((state) => ({ inkBalance: state.inkBalance + Math.max(0, amount) }));
      },

      hydrateFromChain: (payload, opts) => {
        set((state) => {
          let nextBadges = payload.badges ?? state.badges;
          if (opts?.preserveStableBadges && payload.badges) {
            const countsOf = (map: Record<string, Badge>) => {
              const counts = new Map<string, number>();
              for (const b of Object.values(map)) {
                const key = `${b.tier}:${b.projectId}:${b.shape}`;
                counts.set(key, (counts.get(key) ?? 0) + 1);
              }
              return counts;
            };
            const curCounts = countsOf(state.badges);
            const incomingCounts = countsOf(payload.badges);
            if (curCounts.size === incomingCounts.size) {
              let identical = true;
              for (const [k, v] of curCounts.entries()) {
                if (incomingCounts.get(k) !== v) {
                  identical = false;
                  break;
                }
              }
              if (identical) {
                nextBadges = state.badges;
              }
            }
          }

          if (opts?.preserveSelection) {
            const nextStagedBadgeId =
              state.stagedBadgeId && nextBadges[state.stagedBadgeId]
                ? state.stagedBadgeId
                : null;
            return {
              ...state,
              ...payload,
              badges: nextBadges,
              stagedSlotId: state.stagedSlotId,
              stagedBadgeId: nextStagedBadgeId,
            };
          }

          return {
            ...state,
            ...payload,
            badges: nextBadges,
            stagedSlotId: null,
            stagedBadgeId: null,
          };
        });
      },

      applyOptimisticChainUpdate: (updater) => {
        set((state) => ({
          ...state,
          ...updater(state),
        }));
      },

      claimDailyFaucet: () => {
        const state = get();
        if (state.isDailyFaucetClaimed) return 0;

        const nextFirstClaimDay = state.firstClaimDay > 0 ? state.firstClaimDay : state.currentDay;
        const nextCheckins = state.totalCheckins + 1;
        const nextStreak = computeNextSeasonWeekStreak(
          state.currentStreak,
          state.lastClaimDay,
          state.currentDay
        );
        const streakBonusPercent = Math.min(60, nextStreak * 10);
        const effHolderBps = computeEffectiveFaucetHolderBps(
          state.holderMultBps || 10000,
          nextFirstClaimDay,
          nextCheckins
        );
        const calendarBoostPct = Math.round((state.claimMultiplierBonus || 0) * 100);
        const totalMultBps = effHolderBps + streakBonusPercent * 100 + calendarBoostPct * 100;
        const faucetBaseClaim = Math.floor((BASE_FAUCET_INK * totalMultBps) / 10000);

        const { claimableYield: inscriptionYield } = calculateShowcaseTotalYield(state.slots);
        const totalClaimed = faucetBaseClaim + inscriptionYield;

        const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
        const stepBonus =
          !state.tutorialDismissed && !prevProgress.claimedInk ? TUTORIAL_REWARDS.claimedInk : 0;

        set({
          inkBalance: state.inkBalance + totalClaimed + stepBonus,
          lastClaimDay: state.currentDay,
          firstClaimDay: nextFirstClaimDay,
          totalCheckins: nextCheckins,
          calendarProgress: Math.min(40, nextCheckins),
          currentStreak: nextStreak,
          isDailyFaucetClaimed: true,
          tutorialProgress: {
            ...prevProgress,
            claimedInk: true,
          },
        });

        useQuestStore.getState().reportActionProgress('claim_ink', 1);
        return totalClaimed;
      },

      claimCalendarDay: (day: number) => {
        const state = get();
        if (day < 1 || day > 40 || day > state.totalCheckins || state.claimedCalendarDays.includes(day)) {
          return false;
        }

        const updatedClaimed = [...state.claimedCalendarDays, day];
        const updatedPacks = { ...state.unopenedPacks };
        const updatedTokens = { ...state.wildcardTokens };
        const updatedTraits = { ...state.traits };
        const updatedBadges = { ...state.badges };
        let mintedWildcard: Badge | null = null;
        let newMultiplierBonus = state.claimMultiplierBonus;
        let inkReward = 0;

        const mintCalendarWildcard = (tier: 2 | 3 | 4) => {
          updatedTokens[tier] = (updatedTokens[tier] || 0) + 1;
          const badge: Badge = {
            id: `badge-calendar-day${day}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            projectId: 'wildcard',
            shape: 'wildcard',
            tier,
          };
          updatedBadges[badge.id] = badge;
          mintedWildcard = badge;
        };

        if ([2, 5, 9, 14, 22].includes(day)) {
          newMultiplierBonus += 0.05;
        } else if (day === 3 || day === 11) {
          updatedPacks.adventurer = (updatedPacks.adventurer || 0) + 1;
        } else if (day === 6) {
          mintCalendarWildcard(4);
        } else if (day === 8 || day === 28) {
          updatedPacks.explorer = (updatedPacks.explorer || 0) + 2;
        } else if (day === 12) {
          mintCalendarWildcard(3);
        } else if (day === 15) {
          updatedPacks.degen = (updatedPacks.degen || 0) + 1;
        } else if (day === 18) {
          mintCalendarWildcard(2);
        } else if (day === 40) {
          updatedTraits.shiny = true;
        } else {
          inkReward = 150;
        }

        const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
        const stepBonus =
          !state.tutorialDismissed && !prevProgress.claimedInk ? TUTORIAL_REWARDS.claimedInk : 0;

        set({
          claimedCalendarDays: updatedClaimed,
          claimMultiplierBonus: newMultiplierBonus,
          unopenedPacks: updatedPacks,
          wildcardTokens: updatedTokens,
          traits: updatedTraits,
          badges: updatedBadges,
          inkBalance: state.inkBalance + inkReward + stepBonus,
          tutorialProgress: {
            ...prevProgress,
            claimedInk: true,
          },
        });

        const questStore = useQuestStore.getState();
        questStore.reportActionProgress('claim_ink', 1);
        if (mintedWildcard) {
          questStore.reportBadgeAcquired(mintedWildcard);
        }
        return true;
      },

      buyPacks: (packType: PackType, count: number) => {
        if (count <= 0) return false;
        const packCost = PACK_CONFIGS[packType].cost;
        const totalCost = packCost * count;
        let success = false;

        set((state) => {
          if (state.inkBalance < totalCost) return state;
          success = true;
          const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
          const stepBonus =
            !state.tutorialDismissed && !prevProgress.boughtPack ? TUTORIAL_REWARDS.boughtPack : 0;

          return {
            inkBalance: state.inkBalance - totalCost + stepBonus,
            unopenedPacks: {
              ...state.unopenedPacks,
              [packType]: (state.unopenedPacks[packType] || 0) + count,
            },
            tutorialProgress: {
              ...prevProgress,
              boughtPack: true,
            },
          };
        });

        useQuestStore.getState().reportActionProgress('spend_ink', totalCost);
        return success;
      },

      openPacksBatch: (packType: PackType, count: number, affiliation) => {
        if (count <= 0) return null;
        let pulledBadges: Badge[] = [];

        set((state) => {
          const owned = state.unopenedPacks[packType] || 0;
          if (owned < count) return state;

          const updatedBadges = { ...state.badges };
          const newPulls: Badge[] = [];
          const packCfg = PACK_CONFIGS[packType];
          const odds = state.gachaOdds[packType] || packCfg.odds;
          const wcProb = packCfg.wildcardPct / 100;
          const biasProb = packCfg.biasPct / 100;

          for (let p = 0; p < count; p++) {
            for (let s = 0; s < 5; s++) {
              const tier = rollTierFromOdds(odds);
              const isWildcard = Math.random() < wcProb;

              const projectId = isWildcard
                ? 'wildcard'
                : rollProject(
                    packCfg.affiliationType === 'project' ? affiliation?.projectId : undefined,
                    biasProb
                  );

              const shape = isWildcard
                ? 'wildcard'
                : rollShape(
                    packCfg.affiliationType === 'shape' ? affiliation?.shape : undefined,
                    biasProb
                  );

              const newBadge: Badge = {
                id: `badge-${Date.now()}-${p}-${s}-${Math.random().toString(36).slice(2, 9)}`,
                projectId,
                shape,
                tier,
              };

              newPulls.push(newBadge);
              updatedBadges[newBadge.id] = newBadge;
            }
          }

          pulledBadges = newPulls;

          const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
          const shouldGrantStarter = !state.tutorialDismissed && !prevProgress.openedPack;
          const stepBonus = shouldGrantStarter ? TUTORIAL_REWARDS.openedPack : 0;
          let nextStarterProject = state.tutorialStarterProject;

          if (shouldGrantStarter) {
            const now = Date.now();
            const starterProject =
              LOOT_PROJECTS[Math.floor(Math.random() * LOOT_PROJECTS.length)];
            nextStarterProject = starterProject;

            for (let i = 0; i < 2; i++) {
              const id = `badge-tutorial-${now}-${i}-${Math.random().toString(36).slice(2, 8)}`;
              updatedBadges[id] = {
                id,
                projectId: starterProject,
                shape: rollShape(),
                tier: 5,
              };
            }

            const wildcardId = `badge-tutorial-${now}-wc-${Math.random().toString(36).slice(2, 8)}`;
            updatedBadges[wildcardId] = {
              id: wildcardId,
              projectId: 'wildcard',
              shape: 'wildcard',
              tier: 5,
            };
          }

          return {
            badges: updatedBadges,
            inkBalance: state.inkBalance + stepBonus,
            tutorialStarterProject: nextStarterProject,
            unopenedPacks: {
              ...state.unopenedPacks,
              [packType]: owned - count,
            },
            tutorialProgress: {
              ...prevProgress,
              openedPack: true,
            },
          };
        });

        const questStore = useQuestStore.getState();
        questStore.reportActionProgress('pack_any', count);
        questStore.reportActionProgress('pack_bulk', count);
        if (packType === 'adventurer') questStore.reportActionProgress('pack_adv', count);
        if (packType === 'degen') questStore.reportActionProgress('pack_degen', count);

        pulledBadges.forEach((b) => questStore.reportBadgeAcquired(b));

        const jackpot = pulledBadges.find((b) => b.tier <= 2 || b.projectId === 'wildcard');
        if (jackpot) {
          useFeedStore.getState().addEvent({
            actor: 'YOU',
            isPlayer: true,
            actionText: 'unsealed a rare drop:',
            highlightText: `Tier ${jackpot.tier} ${jackpot.projectId.toUpperCase()}`,
            tier: jackpot.tier,
          });
        }

        return pulledBadges.length > 0 ? pulledBadges : null;
      },

      openPack: (cost = PACK_CONFIGS.explorer.cost) => {
        const pulls = get().openPacksBatch('explorer', 1);
        if (pulls) return pulls;

        if (get().inkBalance >= cost) {
          if (get().buyPacks('explorer', 1)) {
            return get().openPacksBatch('explorer', 1);
          }
        }
        return null;
      },

      inscribe: (slotId, badgeId) => {
        let inscribedBadge: Badge | null = null;
        let cost = 0;

        set((state) => {
          const badgeToInscribe = state.badges[badgeId];
          if (!badgeToInscribe) return state;

          if (badgeToInscribe.projectId === 'wildcard' || badgeToInscribe.shape === 'wildcard') {
            return state;
          }

          cost = state.currentDay > 50 ? 0 : INSCRIBE_SETTINGS.calculateCost(badgeToInscribe.tier);
          if (state.inkBalance < cost) return state;

          const updatedBadges = { ...state.badges };
          delete updatedBadges[badgeId];
          inscribedBadge = badgeToInscribe;

          const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
          const stepBonus =
            !state.tutorialDismissed && !prevProgress.inscribedBadge
              ? TUTORIAL_REWARDS.inscribedBadge
              : 0;

          return {
            slots: { ...state.slots, [slotId]: badgeToInscribe },
            badges: updatedBadges,
            unseenBadgeIds: state.unseenBadgeIds.filter((id) => id !== badgeId),
            inkBalance: Math.max(0, state.inkBalance - cost) + stepBonus,
            tutorialProgress: {
              ...prevProgress,
              inscribedBadge: true,
            },
          };
        });

        if (inscribedBadge) {
          useQuestStore.getState().reportActionProgress('inscribe', 1);
          if (cost > 0) useQuestStore.getState().reportActionProgress('spend_ink', cost);
          useFeedStore.getState().addEvent({
            actor: 'YOU',
            isPlayer: true,
            actionText: 'inscribed',
            highlightText: `Slot #${slotId} (${(inscribedBadge as Badge).projectId.toUpperCase()} T${(inscribedBadge as Badge).tier})`,
            tier: (inscribedBadge as Badge).tier,
          });
        }
      },

      swapShowcaseSlots: (slotA, slotB) => {
        if (slotA < 1 || slotA > 8 || slotB < 1 || slotB > 8 || slotA === slotB) {
          return false;
        }
        set((state) => ({
          slots: {
            ...state.slots,
            [slotA]: state.slots[slotB] ?? null,
            [slotB]: state.slots[slotA] ?? null,
          },
        }));
        return true;
      },

      executeSandboxTradeSwap: (offerBadgeId, offerQty, takerBadgeId, wantQty) => {
        if (
          offerBadgeId < 0 ||
          offerBadgeId >= 325 ||
          takerBadgeId < 0 ||
          takerBadgeId >= 325 ||
          offerQty <= 0 ||
          wantQty <= 0
        ) {
          return false;
        }
        const decodeId = (id: number): { tier: number; projectId: string; shape: BadgeShape } => {
          if (id >= 320) {
            return { tier: id - 320 + 1, projectId: 'wildcard', shape: 'wildcard' };
          }
          const tier = Math.floor(id / 64) + 1;
          const rem = id % 64;
          const projectIdx = Math.floor(rem / 4);
          const shapeIdx = rem % 4;
          return {
            tier,
            projectId: LOOT_PROJECTS[projectIdx] ?? 'realms',
            shape: STANDARD_SHAPES[shapeIdx] ?? 'circle',
          };
        };
        const target = decodeId(takerBadgeId);
        const offered = decodeId(offerBadgeId);
        let swapped = false;

        set((state) => {
          const matchingIds = Object.values(state.badges)
            .filter(
              (b) =>
                b.tier === target.tier &&
                b.projectId === target.projectId &&
                b.shape === target.shape
            )
            .map((b) => b.id);
          if (matchingIds.length < wantQty) return state;

          const updatedBadges = { ...state.badges };
          for (let i = 0; i < wantQty; i += 1) {
            delete updatedBadges[matchingIds[i]];
          }
          const now = Date.now();
          for (let j = 0; j < offerQty; j += 1) {
            const newId = `badge-trade-${now}-${j}-${Math.random().toString(36).slice(2, 7)}`;
            updatedBadges[newId] = {
              id: newId,
              tier: offered.tier,
              projectId: offered.projectId,
              shape: offered.shape,
            };
          }
          swapped = true;
          return {
            badges: updatedBadges,
            unseenBadgeIds: state.unseenBadgeIds.filter(
              (id) => !matchingIds.slice(0, wantQty).includes(id)
            ),
          };
        });

        return swapped;
      },

      advanceDay: () => {
        const nextDay = get().currentDay + 1;
        set({
          currentDay: nextDay,
          isDailyFaucetClaimed: false,
        });

        useQuestStore.getState().syncQuests(nextDay);
      },

      injectInk: (amount) => {
        get().addInk(amount);
      },

      resetSlots: () => {
        set(() => ({ slots: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null } }));
      },

      resetInventory: () => set(() => ({ badges: {}, unseenBadgeIds: [] })),

      forgeBadges: (badgeIdsToBurn, targetTier, projectId, shape) => {
        let forgedBadge: Badge | null = null;
        let cost = 0;
        let isPureMerge = false;
        let usedWildcard = false;

        set((state) => {
          if (badgeIdsToBurn.length !== 3) return state;

          const burnedBadges = badgeIdsToBurn
            .map((id) => state.badges[id])
            .filter((b): b is Badge => Boolean(b));
          if (burnedBadges.length !== 3) return state;

          const sourceTier = targetTier + 1;
          cost = getForgeCost(sourceTier);
          if (state.inkBalance < cost) return state;

          // Detect Pure Merge (3 identical non-wildcard project & shape badges) and Wildcard usage
          isPureMerge = burnedBadges.every(
            (b) =>
              b.projectId !== 'wildcard' &&
              b.shape !== 'wildcard' &&
              b.projectId === burnedBadges[0].projectId &&
              b.shape === burnedBadges[0].shape
          );
          usedWildcard = burnedBadges.some(
            (b) => b.projectId === 'wildcard' || b.shape === 'wildcard'
          );

          const updatedBadges = { ...state.badges };
          badgeIdsToBurn.forEach((id) => delete updatedBadges[id]);

          const newBadge: Badge = {
            id: `badge-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
            projectId,
            shape,
            tier: targetTier,
          };

          updatedBadges[newBadge.id] = newBadge;
          forgedBadge = newBadge;

          const prevProgress = { ...DEFAULT_TUTORIAL_PROGRESS, ...state.tutorialProgress };
          const stepBonus =
            !state.tutorialDismissed && !prevProgress.forgedBadge
              ? TUTORIAL_REWARDS.forgedBadge
              : 0;

          return {
            badges: updatedBadges,
            inkBalance: Math.max(0, state.inkBalance - cost) + stepBonus,
            tutorialProgress: {
              ...prevProgress,
              forgedBadge: true,
            },
          };
        });

        if (forgedBadge) {
          const questStore = useQuestStore.getState();
          questStore.reportActionProgress('forge_any', 1);
          questStore.reportActionProgress('forge_bulk', 1);
          if (isPureMerge) {
            questStore.reportActionProgress('forge_pure', 1);
          }
          if (usedWildcard) {
            questStore.reportActionProgress('wildcard', 1);
          }
          questStore.reportBadgeAcquired(forgedBadge);
          if (cost > 0) questStore.reportActionProgress('spend_ink', cost);
        }

        return forgedBadge;
      },

      injectTestBundle: () => {
        set((state) => {
          const updatedBadges = { ...state.badges };
          const updatedPacks = {
            explorer: (state.unopenedPacks?.explorer || 0) + 3,
            adventurer: (state.unopenedPacks?.adventurer || 0) + 3,
            degen: (state.unopenedPacks?.degen || 0) + 3,
          };

          const now = Date.now();

          const guaranteedSets: Array<{ projectId: string; shape: BadgeShape; tier: number }> = [
            { projectId: 'realms', shape: 'circle', tier: 5 },
            { projectId: 'realms', shape: 'square', tier: 5 },
            { projectId: 'realms', shape: 'hexagon', tier: 5 },

            { projectId: 'banners', shape: 'triangle', tier: 5 },
            { projectId: 'banners', shape: 'triangle', tier: 5 },
            { projectId: 'banners', shape: 'triangle', tier: 5 },

            { projectId: 'treasure', shape: 'square', tier: 4 },
            { projectId: 'treasure', shape: 'square', tier: 4 },
            { projectId: 'treasure', shape: 'circle', tier: 4 },

            { projectId: 'bibliotheca', shape: 'triangle', tier: 4 },
            { projectId: 'bibliotheca', shape: 'triangle', tier: 4 },
            { projectId: 'wildcard', shape: 'wildcard', tier: 4 },
          ];

          guaranteedSets.forEach((item, idx) => {
            const id = `badge-seed-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
            updatedBadges[id] = {
              id,
              projectId: item.projectId,
              shape: item.shape,
              tier: item.tier,
            };
          });

          for (let i = 0; i < 6; i++) {
            const tier = Math.floor(Math.random() * 4) + 2;
            const projectId = LOOT_PROJECTS[Math.floor(Math.random() * LOOT_PROJECTS.length)];
            const shape = STANDARD_SHAPES[Math.floor(Math.random() * STANDARD_SHAPES.length)];
            const id = `badge-test-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`;
            updatedBadges[id] = {
              id,
              projectId,
              shape,
              tier,
            };
          }

          return {
            inkBalance: state.inkBalance + 1000,
            unopenedPacks: updatedPacks,
            badges: updatedBadges,
          };
        });
      },

      markBadgesAsSeen: (badgeIds: string[]) =>
        set((state) => ({
          unseenBadgeIds: state.unseenBadgeIds.filter((id) => !badgeIds.includes(id)),
        })),
    }),

    {
      name: 'loot-showcase-gameplay-state',
      partialize: (state) => ({
        inkBalance: state.inkBalance,
        currentDay: state.currentDay,
        lastClaimDay: state.lastClaimDay,
        firstClaimDay: state.firstClaimDay,
        totalCheckins: state.totalCheckins,
        calendarProgress: state.calendarProgress,
        claimedCalendarDays: state.claimedCalendarDays,
        currentStreak: state.currentStreak,
        isDailyFaucetClaimed: state.isDailyFaucetClaimed,
        claimMultiplierBonus: state.claimMultiplierBonus,
        holderMultBps: state.holderMultBps,
        wildcardTokens: state.wildcardTokens,
        unopenedPacks: state.unopenedPacks,
        traits: state.traits,
        slots: state.slots,
        badges: state.badges,
        dismissedTips: state.dismissedTips,
        tutorialDismissed: state.tutorialDismissed,
        tutorialProgress: state.tutorialProgress,
        tutorialStarterProject: state.tutorialStarterProject,
        tutorialCompletionClaimed: state.tutorialCompletionClaimed,
        uiTheme: state.uiTheme,
        gachaOpeningMode: state.gachaOpeningMode,
      }),
    }
  )
);