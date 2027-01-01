// src/lib/calendarData.ts

import type { CalendarRewardConfig } from '@/components/rewards/types';

export const SEASONAL_CALENDAR_CONFIG: CalendarRewardConfig[] = Array.from(
  { length: 40 },
  (_, idx) => {
    const day = idx + 1;

    // Daily Claim Bonus Milestones — early_ramp (Days 2, 5, 9, 14, 22)
    if ([2, 5, 9, 14, 22].includes(day)) {
      return {
        day,
        type: 'engine_builder',
        title: '+5% Daily Claim Bonus',
        description: 'Permanent additive boost to your Daily Faucet claims.',
        additiveBoostPercent: 5,
      };
    }

    // Gacha Packs — early_ramp (Days 3, 8, 11, 15, 28) — No redundant explainer text
    if (day === 3 || day === 11) {
      return {
        day,
        type: 'gacha',
        title: '1x Adventurer Pack',
        description: '',
        packType: 'adventurer',
        packCount: 1,
      };
    }
    if (day === 8 || day === 28) {
      return {
        day,
        type: 'gacha',
        title: '2x Explorer Packs',
        description: '',
        packType: 'explorer',
        packCount: 2,
      };
    }
    if (day === 15) {
      return {
        day,
        type: 'gacha',
        title: '1x Degen Pack',
        description: '',
        packType: 'degen',
        packCount: 1,
      };
    }

    // Wildcard Badges — early_ramp (Days 6, 12, 18) — No redundant explainer text
    if (day === 6) {
      return {
        day,
        type: 'utility',
        title: 'T4 Wildcard Badge',
        description: '',
        wildcardTier: 4,
      };
    }
    if (day === 12) {
      return {
        day,
        type: 'utility',
        title: 'T3 Wildcard Badge',
        description: '',
        wildcardTier: 3,
      };
    }
    if (day === 18) {
      return {
        day,
        type: 'utility',
        title: 'T2 Wildcard Badge',
        description: '',
        wildcardTier: 2,
      };
    }

    // The Trophy (Day 40)
    if (day === 40) {
      return {
        day,
        type: 'trophy',
        title: 'Shiny Cosmetic Trait',
        description: 'Exclusive cosmetic trait applied permanently to your Showcase.',
        isCosmeticTrophy: true,
      };
    }

    // Baseline Resource Padding Days
    return {
      day,
      type: 'resource',
      title: '+150',
      description: '',
      inkAmount: 150,
    };
  }
);