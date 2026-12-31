// src/components/dashboard/MobileBottomNav.tsx

import React from 'react';
import { ArrowLeftRight, Crown, Flame, Gift } from 'lucide-react';
import { SealedPackIcon, OpenPackIcon } from '@/components/ui/ReliquaryIcons';
import { CONTROL_THEMES } from '@/lib/theme';

export type MobileTab = 'packs' | 'showcase' | 'forge' | 'gacha' | 'trade' | 'rewards';

interface MobileBottomNavProps {
  currentTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
  packCount?: number;
  incomingOffersCount?: number;
  unclaimedRewardsCount?: number;
  tutorialHighlightTab?: MobileTab | null;
}

export default function MobileBottomNav({
  currentTab,
  onSelectTab,
  packCount = 0,
  incomingOffersCount = 0,
  unclaimedRewardsCount = 0,
  tutorialHighlightTab = null,
}: MobileBottomNavProps) {
  const tabs: Array<{
    id: MobileTab;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    count?: number;
    isAlert?: boolean;
    dividerAfter?: boolean;
  }> = [
    // Slot 1: Pack Depot
    {
      id: 'packs',
      label: 'Packs',
      icon: SealedPackIcon,
      count: packCount > 0 ? packCount : undefined,
      dividerAfter: true,
    },
    // Slots 2–5: Core Workbenches
    {
      id: 'showcase',
      label: 'Showcase',
      icon: Crown,
    },
    {
      id: 'forge',
      label: 'Forge',
      icon: Flame,
    },
    {
      id: 'gacha',
      label: 'Open',
      icon: OpenPackIcon,
    },
    {
      id: 'trade',
      label: 'Trade',
      icon: ArrowLeftRight,
      count: incomingOffersCount > 0 ? incomingOffersCount : undefined,
      isAlert: incomingOffersCount > 0,
      dividerAfter: true,
    },
    // Slot 6: Rewards & Progression
    {
      id: 'rewards',
      label: 'Rewards',
      icon: Gift,
      count: unclaimedRewardsCount > 0 ? unclaimedRewardsCount : undefined,
      isAlert: unclaimedRewardsCount > 0,
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 reliquary-hud rounded-none border-x-0 border-b-0 border-t border-bronze-bright/20 backdrop-blur-md px-0.5 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] shadow-[0_-8px_28px_rgba(0,0,0,0.65)]"
    >
      <div className="grid grid-cols-6 items-center w-full max-w-md mx-auto h-14">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = currentTab === tab.id;
          const isTutorialHighlighted = tutorialHighlightTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center h-full w-full py-1 transition-all select-none active:scale-95 cursor-pointer ${
                tab.dividerAfter ? 'border-r border-bronze-bright/12' : ''
              } ${
                isActive
                  ? 'text-ivory'
                  : 'text-neutral-500 hover:text-neutral-300'
              } ${
                isTutorialHighlighted
                  ? 'ring-2 ring-inset ring-bronze-bright/90 bg-bronze-bright/12 rounded-lg text-ivory'
                  : ''
              }`}
            >
              {/* Active Indicator Bar */}
              {isActive && (
                <span className="absolute top-0 w-8 h-0.5 bg-gradient-to-r from-bronze-bright via-emerald-400 to-bronze-bright rounded-full shadow-[0_0_10px_rgba(201,169,110,0.65)]" />
              )}

              <div className="relative flex items-center justify-center">
                <Icon
                  size={18}
                  className={`transition-transform duration-200 ${
                    isActive
                      ? 'scale-110 text-emerald-300'
                      : tab.isAlert
                        ? 'text-purple-300 animate-[pulse_2.8s_ease-in-out_infinite]'
                        : ''
                  }`}
                />
                {tab.count !== undefined && (
                  <span
                    className={`absolute -top-1.5 -right-3 ${
                      tab.isAlert
                        ? `${CONTROL_THEMES.alertPill} min-w-[16px] h-4 text-[10px]`
                        : `${CONTROL_THEMES.stackPill} min-w-[14px] h-3.5 px-1 text-[9px] flex items-center justify-center`
                    }`}
                  >
                    {tab.count > 99 ? '99+' : tab.count}
                  </span>
                )}
              </div>

              <span
                className={`text-[9.5px] tracking-normal mt-1 transition-colors whitespace-nowrap ${
                  isActive ? 'text-ivory font-semibold' : 'text-neutral-400 font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}