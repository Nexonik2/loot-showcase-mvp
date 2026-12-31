// src/components/DevPanel.tsx

import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  useShowcaseStore,
  STANDARD_SHAPES,
  type GachaDelayCurve,
  type GachaOpeningMode,
  type GachaFxPreview,
} from '@/store/useShowcaseStore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import BadgeCard from '@/components/BadgeCard';
import { PROJECT_ICON_VECTORS } from '@/lib/badgeVectors';
import { SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES, TIER_THEMES, UI_THEME_META } from '@/lib/theme';
import { isSponsoredPaymasterActive, useChainStore } from '@/store/useChainStore';
import {
  setMasterVolume,
  setAudioMuted,
  getMasterVolume,
  getAudioMuted,
} from '@/lib/forgeAudio';
import {
  Settings,
  Droplet,
  Calendar,
  PackagePlus,
  Trash2,
  X,
  Volume2,
  VolumeX,
  RotateCcw,
  PieChart,
  Wrench,
  Sliders,
  Circle,
  Square,
  Triangle,
  Hexagon,
  Star,
  HelpCircle,
  Check,
  Timer,
  Play,
  Eye,
  Palette,
} from 'lucide-react';

type DrawerTab = 'stats' | 'settings' | 'sandbox';

const renderSmallShapeIcon = (shape: string) => {
  switch (shape) {
    case 'circle':
      return <Circle className="w-2.5 h-2.5 inline text-neutral-400" />;
    case 'square':
      return <Square className="w-2.5 h-2.5 inline text-neutral-400" />;
    case 'triangle':
      return <Triangle className="w-2.5 h-2.5 inline text-neutral-400" />;
    case 'wildcard':
      return <Star className="w-2.5 h-2.5 inline text-amber-400 fill-amber-400" />;
    case 'hexagon':
    default:
      return <Hexagon className="w-2.5 h-2.5 inline text-neutral-400" />;
  }
};

export default function DevPanel() {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>('stats');
  const [volume, setVolume] = useState<number[]>([Math.round(getMasterVolume() * 100)]);
  const [isMuted, setIsMutedState] = useState<boolean>(getAudioMuted());
  const [guidesRestored, setGuidesRestored] = useState<boolean>(false);
  const [tutorialRestarted, setTutorialRestarted] = useState<boolean>(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState<boolean>(false);
  const [galleryTier, setGalleryTier] = useState<number>(1);

  useEffect(() => {
    if (!isGalleryOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsGalleryOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isGalleryOpen]);

  const crestProjectIds = useMemo(
    () => Object.entries(PROJECT_ICON_VECTORS).filter(([, layers]) => layers !== null).map(([id]) => id),
    []
  );

  const badges = useShowcaseStore((state) => state.badges);
  const injectInk = useShowcaseStore((state) => state.injectInk);
  const advanceDay = useShowcaseStore((state) => state.advanceDay);
  const resetSlots = useShowcaseStore((state) => state.resetSlots);
  const injectTestBundle = useShowcaseStore((state) => state.injectTestBundle);
  const resetHelpTips = useShowcaseStore((state) => state.resetHelpTips);
  const resetTutorial = useShowcaseStore((state) => state.resetTutorial);
  const gachaDelayCurve = useShowcaseStore((state) => state.gachaDelayCurve);
  const gachaOpeningMode = useShowcaseStore((state) => state.gachaOpeningMode);
  const gachaFxPreview = useShowcaseStore((state) => state.gachaFxPreview);
  const setGachaDelayCurve = useShowcaseStore((state) => state.setGachaDelayCurve);
  const setGachaOpeningMode = useShowcaseStore((state) => state.setGachaOpeningMode);
  const setGachaFxPreview = useShowcaseStore((state) => state.setGachaFxPreview);
  const uiTheme = useShowcaseStore((state) => state.uiTheme);
  const setUiTheme = useShowcaseStore((state) => state.setUiTheme);
  const chainMode = useChainStore((state) => state.mode);
  const setChainMode = useChainStore((state) => state.setMode);
  const isSessionDeployed = useChainStore((state) => state.isSessionDeployed);
  const paymasterEnabled = useChainStore((state) => state.paymasterEnabled);
  const onchainTestnetAdvanceDays = useChainStore((state) => state.onchainTestnetAdvanceDays);
  const resetSepoliaTutorial = useChainStore((state) => state.resetSepoliaTutorial);
  const isSepoliaMode = chainMode === 'sepolia';
  const canExecuteOnchain = isSessionDeployed || isSponsoredPaymasterActive(paymasterEnabled);

  // Aggregate collection breakdown for the Stats tab
  const summary = useMemo(() => {
    const total = Object.keys(badges).length;
    const byTier: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const byProject: Record<string, { total: number; shapes: Record<string, number> }> = {};
    const byShape: Record<string, number> = {};

    Object.values(badges).forEach((badge) => {
      byTier[badge.tier] = (byTier[badge.tier] || 0) + 1;
      byShape[badge.shape] = (byShape[badge.shape] || 0) + 1;

      if (!byProject[badge.projectId]) {
        byProject[badge.projectId] = { total: 0, shapes: {} };
      }
      byProject[badge.projectId].total += 1;
      byProject[badge.projectId].shapes[badge.shape] =
        (byProject[badge.projectId].shapes[badge.shape] || 0) + 1;
    });

    const sortedProjects = Object.entries(byProject).sort(([projA], [projB]) => {
      if (projA === 'wildcard') return -1;
      if (projB === 'wildcard') return 1;
      return projA.localeCompare(projB);
    });

    return { total, byTier, byShape, sortedProjects };
  }, [badges]);

  const handleVolumeChange = (vals: number[]) => {
    const val = vals[0] ?? 0;
    setVolume([val]);
    setMasterVolume(val / 100);
    if (val > 0 && isMuted) {
      setIsMutedState(false);
      setAudioMuted(false);
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMutedState(nextMuted);
    setAudioMuted(nextMuted);
  };

  const handleRestoreGuides = () => {
    resetHelpTips();
    setGuidesRestored(true);
    setTimeout(() => setGuidesRestored(false), 1800);
  };

  const handleReplayTutorial = () => {
    if (isSepoliaMode) {
      resetSepoliaTutorial();
    } else {
      resetTutorial();
    }
    setTutorialRestarted(true);
    setTimeout(() => setTutorialRestarted(false), 1800);
  };

  const handleResetProfile = () => {
    localStorage.removeItem('loot-showcase-gameplay-state');
    localStorage.removeItem('loot-archiver-gameplay-state');
    localStorage.removeItem('archiver-quest-board-state');
    window.location.reload();
  };

  return (
    <aside
      aria-label="Settings, Collection Stats & Sandbox Tools"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-3.5 lg:bottom-6 lg:right-6 z-50"
    >
      {/* Floating Toggle Button */}
      {!isOpen && (
        <Button
          aria-label="Open Settings & Collection Stats"
          onClick={() => setIsOpen(true)}
          className="reliquary-hud rounded-full w-11 h-11 sm:w-12 sm:h-12 backdrop-blur-md text-neutral-300 hover:text-ivory hover:border-bronze-bright/40 shadow-xl flex items-center justify-center p-0 transition-all active:scale-95 cursor-pointer"
        >
          <Settings size={20} />
        </Button>
      )}

      {/* Popover Drawer Card (p-0 gap-0 overrides Shadcn Card default py-6 gap-6) */}
      {isOpen && (
        <Card className={`p-0 gap-0 w-[calc(100vw-1.75rem)] max-w-80 sm:max-w-96 backdrop-blur-md overflow-hidden ring-0 ${SURFACE_THEMES.modalShell}`}>
          <CardHeader className="px-4 py-2.5 border-b border-bronze-bright/15 flex flex-row items-center justify-between bg-obsidian-950/60 space-y-0">
            <CardTitle className={`text-sm flex items-center gap-2 ${TYPOGRAPHY_THEMES.sectionTitle}`}>
              <Settings size={14} className="text-bronze-bright shrink-0" />
              <span>Utility &amp; Settings</span>
            </CardTitle>

            {/* Standardized Circular Crimson Close Button */}
            <button
              type="button"
              aria-label="Close Settings Drawer"
              onClick={() => setIsOpen(false)}
              className={`${CONTROL_THEMES.dismissBtn} w-7 h-7 sm:w-7 sm:h-7 active:scale-95`}
            >
              <X size={14} />
            </button>
          </CardHeader>

          {/* 3-Tab Segmented Switcher (Tight spacing directly below header) */}
          <div className="px-3.5 pt-2.5 pb-2 bg-obsidian-950/45 border-b border-bronze-bright/12">
            <div className={`grid grid-cols-3 text-[11px] ${CONTROL_THEMES.tabRail}`}>
              <button
                type="button"
                onClick={() => setActiveTab('stats')}
                className={`h-8 rounded-lg tracking-normal flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'stats' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
                }`}
              >
                <PieChart size={12} className="text-emerald-400 shrink-0" />
                <span>Stats ({summary.total})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`h-8 rounded-lg tracking-normal flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'settings' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
                }`}
              >
                <Sliders size={12} className="text-amber-400 shrink-0" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('sandbox')}
                className={`h-8 rounded-lg tracking-normal flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'sandbox' ? CONTROL_THEMES.tabActive : CONTROL_THEMES.tabInactive
                }`}
              >
                <Wrench size={12} className="text-purple-400 shrink-0" />
                <span>Sandbox</span>
              </button>
            </div>
          </div>

          <CardContent className="p-3.5 flex flex-col gap-3 text-xs max-h-[60dvh] overflow-y-auto custom-scrollbar">
            {/* TAB 1: COLLECTION STATS */}
            {activeTab === 'stats' && (
              <div className="flex flex-col gap-2.5">
                {/* Explicit Context Header */}
                <div className="flex items-center justify-between px-1">
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Inventory Summary
                  </span>
                  <span className={`${TYPOGRAPHY_THEMES.numericValue} text-[11px] text-emerald-400`}>
                    {summary.total} Badges Held
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* By Tier */}
                  <div className={`p-2.5 ${SURFACE_THEMES.well}`}>
                    <span className={`${TYPOGRAPHY_THEMES.microLabel} block mb-1.5`}>
                      By Tier
                    </span>
                    <div className="flex flex-col gap-1">
                      {[1, 2, 3, 4, 5].map((t) => (
                        <div key={t} className="flex justify-between text-neutral-400">
                          <span>Tier {t}:</span>
                          <span className={`${TYPOGRAPHY_THEMES.numericValue} text-ivory`}>
                            {summary.byTier[t] || 0}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* By Shape */}
                  <div className={`p-2.5 ${SURFACE_THEMES.well}`}>
                    <span className={`${TYPOGRAPHY_THEMES.microLabel} block mb-1.5`}>
                      By Shape
                    </span>
                    <div className="flex flex-col gap-1">
                      {Object.entries(summary.byShape).length === 0 ? (
                        <span className="text-neutral-600">None</span>
                      ) : (
                        Object.entries(summary.byShape).map(([shape, count]) => (
                          <div
                            key={shape}
                            className="flex items-center justify-between text-neutral-400"
                          >
                            <span className="capitalize flex items-center gap-1.5 truncate">
                              {renderSmallShapeIcon(shape)} {shape}
                            </span>
                            <span className={`${TYPOGRAPHY_THEMES.numericValue} text-ivory`}>{count}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* By Project */}
                <div className={`p-2.5 ${SURFACE_THEMES.well}`}>
                  <span className={`${TYPOGRAPHY_THEMES.microLabel} block mb-1.5`}>
                    By Project
                  </span>
                  <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto custom-scrollbar pr-1">
                    {summary.sortedProjects.length === 0 ? (
                      <span className="text-neutral-600">No badges owned yet.</span>
                    ) : (
                      summary.sortedProjects.map(([proj, data]) => (
                        <div
                          key={proj}
                          className="flex items-center justify-between text-neutral-400 border-b border-bronze-bright/10 pb-1 last:border-none last:pb-0"
                        >
                          <span className="capitalize font-medium text-neutral-200">{proj}</span>
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1.5 opacity-80">
                              {Object.entries(data.shapes).map(([sh, cnt]) => (
                                <span
                                  key={sh}
                                  className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums"
                                >
                                  {renderSmallShapeIcon(sh)}
                                  {cnt}
                                </span>
                              ))}
                            </div>
                            <span className={`${TYPOGRAPHY_THEMES.numericValue} text-emerald-400 min-w-[20px] text-right`}>
                              {data.total}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PLAYER SETTINGS */}
            {activeTab === 'settings' && (
              <div className="flex flex-col gap-3">
                {/* Audio & Volume Controls */}
                <div className={`flex flex-col gap-2.5 p-3 ${SURFACE_THEMES.well}`}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-300 tracking-normal">
                    <span className="flex items-center gap-1.5">
                      {isMuted || volume[0] === 0 ? (
                        <VolumeX size={13} className="text-red-400" />
                      ) : (
                        <Volume2 size={13} className="text-emerald-400" />
                      )}
                      Sound Effects Volume
                    </span>
                    <span className={`${TYPOGRAPHY_THEMES.numericValue} text-ivory`}>
                      {isMuted ? 'Muted' : `${volume[0]}%`}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleToggleMute}
                      className={`h-8 px-2.5 text-[11px] font-sans font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
                        isMuted
                          ? 'ui-keep-dark bg-red-950/80 border border-red-800 text-red-300 hover:bg-red-900'
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      {isMuted ? 'Unmute' : 'Mute'}
                    </Button>

                    <Slider
                      dir="ltr"
                      value={isMuted ? [0] : volume}
                      onValueChange={handleVolumeChange}
                      max={100}
                      step={5}
                      className="w-full cursor-pointer"
                    />
                  </div>
                </div>

                {/* Interface Theme Selector */}
                <div className={`flex flex-col gap-2 p-3 ${SURFACE_THEMES.well}`}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-300 tracking-normal">
                    <span className="flex items-center gap-1.5">
                      <Palette size={13} className="text-bronze-bright shrink-0" />
                      Interface Theme
                    </span>
                    <span className="text-[11px] font-medium text-ivory">
                      {UI_THEME_META.find((t) => t.id === uiTheme)?.label ?? 'Obsidian'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {UI_THEME_META.map((skin, idx) => {
                      const isActive = uiTheme === skin.id;
                      const isFullSpan = idx === UI_THEME_META.length - 1 && UI_THEME_META.length % 2 === 1;
                      return (
                        <button
                          key={skin.id}
                          type="button"
                          onClick={() => setUiTheme(skin.id)}
                          aria-pressed={isActive}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-all cursor-pointer ${
                            isFullSpan ? 'col-span-2' : ''
                          } ${isActive ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle}`}
                        >
                          <span
                            aria-hidden="true"
                            className="w-5 h-5 rounded-md border shrink-0 flex items-center justify-center shadow-inner"
                            style={{
                              backgroundColor: skin.swatchBg,
                              borderColor: skin.swatchBorder,
                            }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: skin.swatchAccent }}
                            />
                          </span>
                          <span className="flex flex-col min-w-0 leading-tight">
                            <span className="text-[11px] font-semibold text-ivory truncate">
                              {skin.label}
                            </span>
                            <span className="text-[10px] text-neutral-400 truncate">
                              {skin.subtitle}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Pack Opening Mode */}
                <div className={`flex flex-col gap-2 p-3 ${SURFACE_THEMES.well}`}>
                  <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-300 tracking-normal">
                    <span className="flex items-center gap-1.5">
                      <Play size={13} className="text-bronze-bright shrink-0" />
                      Pack Opening Mode
                    </span>
                    <span className="text-[11px] font-medium text-ivory">
                      {gachaOpeningMode === 'auto' ? 'Auto' : 'Tap-to-Open'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto', subtitle: 'Plays automatically' },
                        { id: 'step', label: 'Tap-to-Open', subtitle: '3 interactive taps' },
                      ] as ReadonlyArray<{ id: GachaOpeningMode; label: string; subtitle: string }>
                    ).map((mode) => {
                      const isActive = gachaOpeningMode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setGachaOpeningMode(mode.id)}
                          aria-pressed={isActive}
                          className={`flex flex-col px-2.5 py-2 rounded-lg text-left transition-all cursor-pointer leading-tight ${
                            isActive ? CONTROL_THEMES.chipActive : CONTROL_THEMES.chipIdle
                          }`}
                        >
                          <span className="text-[11px] font-semibold text-ivory truncate">
                            {mode.label}
                          </span>
                          <span className="text-[10px] text-neutral-400 truncate mt-0.5">
                            {mode.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Onboarding Help Guides Reset */}
                <div className={`flex flex-col gap-2 p-3 ${SURFACE_THEMES.well}`}>
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Workbench Onboarding
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleReplayTutorial}
                    className={`h-9 w-full text-xs font-medium rounded-lg transition-all active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 ${CONTROL_THEMES.ctaSecondary}`}
                  >
                    {tutorialRestarted ? (
                      <>
                        <Check size={14} className="text-emerald-400" />
                        <span>Tutorial Restarted!</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw size={14} className="text-bronze-bright" />
                        <span>Replay Playtester Tutorial</span>
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleRestoreGuides}
                    className={`h-9 w-full text-xs font-medium rounded-lg transition-all active:scale-95 cursor-pointer flex items-center justify-center gap-1.5 ${CONTROL_THEMES.ctaSecondary}`}
                  >
                    {guidesRestored ? (
                      <>
                        <Check size={14} className="text-emerald-400" />
                        <span>Guides Restored!</span>
                      </>
                    ) : (
                      <>
                        <HelpCircle size={14} className="text-bronze-bright" />
                        <span>Restore Workbench Guides</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {/* TAB 3: DEVELOPER SANDBOX */}
            {activeTab === 'sandbox' && (
              <div className="flex flex-col gap-3.5">
                {isSepoliaMode && (
                  <>
                    <div className={`p-3 flex flex-col gap-2 border-amber-700/50 bg-amber-950/30 ${SURFACE_THEMES.well}`}>
                      <span className="text-[11px] font-semibold text-amber-300">
                        Local Sandbox cheats are disabled on Starknet Sepolia.
                      </span>
                      <span className="text-[10px] leading-snug text-amber-200/80">
                        Injection tools (+Badges, +INK, Advance Day, Clear Slots, Reset Sandbox) apply only in Local Sandbox. Testnet Time Controls, Pack Unsealing Pacing, and Crest Preview remain active below.
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void setChainMode('sandbox')}
                        className={`h-8 text-xs font-semibold rounded-lg cursor-pointer ${CONTROL_THEMES.ctaSecondary}`}
                      >
                        Switch to Local Sandbox
                      </Button>
                    </div>

                    <div className={`p-3 flex flex-col gap-2 border-blue-700/45 bg-blue-950/25 ${SURFACE_THEMES.well}`}>
                      <span className={TYPOGRAPHY_THEMES.microLabel}>
                        Sepolia Testnet Time Controls
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!canExecuteOnchain}
                          onClick={() => void onchainTestnetAdvanceDays(1)}
                          className={`ui-keep-dark h-8 text-xs font-medium rounded-lg ${
                            !canExecuteOnchain
                              ? CONTROL_THEMES.ctaDisabled
                              : 'bg-blue-950/85 border border-blue-800/75 text-blue-200 hover:bg-blue-900 hover:text-white transition-all active:scale-95 cursor-pointer'
                          }`}
                        >
                          <Calendar size={12} className="mr-1 text-blue-400" /> +1 Day (Onchain)
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!canExecuteOnchain}
                          onClick={() => void onchainTestnetAdvanceDays(5)}
                          className={`ui-keep-dark h-8 text-xs font-medium rounded-lg ${
                            !canExecuteOnchain
                              ? CONTROL_THEMES.ctaDisabled
                              : 'bg-blue-950/85 border border-blue-800/75 text-blue-200 hover:bg-blue-900 hover:text-white transition-all active:scale-95 cursor-pointer'
                          }`}
                        >
                          <Calendar size={12} className="mr-1 text-blue-400" /> +5 Days (Onchain)
                        </Button>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!canExecuteOnchain}
                        onClick={() => void onchainTestnetAdvanceDays(50)}
                        className={`ui-keep-dark h-8 w-full text-xs font-semibold rounded-lg ${
                          !canExecuteOnchain
                            ? CONTROL_THEMES.ctaDisabled
                            : 'bg-purple-950/75 border border-purple-700/70 text-purple-200 hover:bg-purple-900/80 hover:text-white transition-all active:scale-95 cursor-pointer'
                        }`}
                      >
                        Jump to Day 50 (Enter Post-Season)
                      </Button>
                      <span className="text-[10px] leading-snug text-neutral-400">
                        Advances time for your active wallet only. Enters the 7-day Post-Season: gameplay &amp; badge trading freeze, Showcase inscriptions &amp; slot swaps cost 0 INK, and you can mint your tradable ERC-721 Showcase NFT.
                      </span>
                    </div>
                  </>
                )}

                {/* 1. Fast Sandbox Injection */}
                <div className="flex flex-col gap-1.5">
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Fast Sandbox Injection
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isSepoliaMode}
                    onClick={injectTestBundle}
                    className={`w-full font-bold h-9 text-xs flex items-center justify-center gap-2 rounded-lg transition-all ${
                      isSepoliaMode
                        ? CONTROL_THEMES.ctaDisabled
                        : `active:scale-95 cursor-pointer ${CONTROL_THEMES.ctaGlossyPurple}`
                    }`}
                  >
                    <PackagePlus size={14} />
                    +18 Badges &amp; +3 All Packs
                  </Button>
                </div>

                {/* 2. Pack Unsealing Pacing */}
                <div className={`p-2.5 flex flex-col gap-2 ${SURFACE_THEMES.well}`}>
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Pack Unsealing Pacing
                  </span>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 shrink-0">
                        <Timer size={11} className="text-bronze-bright" />
                        Curve
                      </span>
                      <div className="flex items-center gap-1 flex-wrap justify-end">
                        {(
                          [
                            { id: 'linear', label: 'Linear' },
                            { id: 'increasing', label: 'Increasing' },
                            { id: 'decreasing', label: 'Decreasing' },
                          ] as ReadonlyArray<{ id: GachaDelayCurve; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setGachaDelayCurve(opt.id)}
                            className={`h-7 px-2 rounded-md text-[11px] font-medium tracking-normal transition-colors cursor-pointer ${
                              gachaDelayCurve === opt.id
                                ? CONTROL_THEMES.chipActive
                                : CONTROL_THEMES.chipIdle
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 shrink-0">
                        <Star size={11} className="text-bronze-bright" />
                        VFX
                      </span>
                      <div className="flex items-center gap-1 flex-wrap justify-end">
                        {(
                          [
                            { id: 'natural', label: 'Natural' },
                            { id: 'epic', label: 'Epic' },
                            { id: 'wildcard', label: 'Wildcard' },
                          ] as ReadonlyArray<{ id: GachaFxPreview; label: string }>
                        ).map((fx) => (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() => setGachaFxPreview(fx.id)}
                            className={`h-7 px-2 rounded-md text-[11px] font-medium tracking-normal transition-colors cursor-pointer ${
                              gachaFxPreview === fx.id
                                ? CONTROL_THEMES.chipActive
                                : CONTROL_THEMES.chipIdle
                            }`}
                          >
                            {fx.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Economy & Progression */}
                <div className="flex flex-col gap-1.5">
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Economy &amp; Time Travel
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSepoliaMode}
                      onClick={() => injectInk(1000)}
                      className={`ui-keep-dark h-9 text-xs font-mono font-semibold rounded-lg flex items-center justify-center gap-1.5 ${
                        isSepoliaMode
                          ? CONTROL_THEMES.ctaDisabled
                          : 'bg-emerald-950/85 border border-emerald-800/75 text-emerald-300 hover:bg-emerald-900 hover:text-white transition-all active:scale-95 cursor-pointer'
                      }`}
                    >
                      <span>+1,000</span>
                      <Droplet size={13} className="text-emerald-400 fill-emerald-400/25" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSepoliaMode}
                      onClick={advanceDay}
                      className={`ui-keep-dark h-9 text-xs font-medium rounded-lg ${
                        isSepoliaMode
                          ? CONTROL_THEMES.ctaDisabled
                          : 'bg-blue-950/85 border border-blue-800/75 text-blue-300 hover:bg-blue-900 hover:text-white transition-all active:scale-95 cursor-pointer'
                      }`}
                    >
                      <Calendar size={13} className="mr-1 text-blue-400" /> Advance Day
                    </Button>
                  </div>
                </div>

                {/* 4. Badge Crest QA Gallery */}
                <div className="flex flex-col gap-1.5">
                  <span className={TYPOGRAPHY_THEMES.microLabel}>
                    Vector Crest Inspection
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsGalleryOpen(true)}
                    className={`w-full h-9 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 ${CONTROL_THEMES.ctaSecondary}`}
                  >
                    <Eye size={14} className="text-bronze-bright" />
                    <span>Preview Badge Crests ({crestProjectIds.length})</span>
                  </Button>
                </div>

                {/* 5. Reset Controls */}
                <div className="flex flex-col gap-1.5 pt-2 border-t border-bronze-bright/12">
                  <span className="text-[11px] font-semibold text-red-400/85 tracking-normal">
                    Reset Controls
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSepoliaMode}
                      onClick={resetSlots}
                      className={`h-9 text-xs font-medium rounded-lg ${
                        isSepoliaMode
                          ? CONTROL_THEMES.ctaDisabled
                          : 'bg-amber-950/30 border border-amber-800/60 text-amber-300 hover:bg-amber-900/40 hover:text-white transition-all active:scale-95 cursor-pointer'
                      }`}
                    >
                      <RotateCcw size={12} className="mr-1 text-amber-400" /> Clear Slots
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSepoliaMode}
                      onClick={handleResetProfile}
                      className={`h-9 text-xs font-semibold rounded-lg ${
                        isSepoliaMode
                          ? CONTROL_THEMES.ctaDisabled
                          : 'bg-red-950/50 border border-red-800/80 text-red-300 hover:bg-red-900/70 hover:text-white transition-all active:scale-95 cursor-pointer'
                      }`}
                    >
                      <Trash2 size={12} className="mr-1 text-red-400" /> Reset Sandbox
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Crest Gallery Inspection Modal */}
      {isGalleryOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Badge Crest Gallery"
            onClick={() => setIsGalleryOpen(false)}
            className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-6 bg-[#050507]/85 backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-3xl max-h-[88dvh] flex flex-col overflow-hidden ${SURFACE_THEMES.modalShell}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-bronze-bright/15 bg-obsidian-950/60 shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className={`${TYPOGRAPHY_THEMES.sectionTitle} text-sm sm:text-base`}>
                    Badge Crest Gallery
                  </span>
                  <span className={`${TYPOGRAPHY_THEMES.numericValue} text-xs text-neutral-400`}>
                    ({crestProjectIds.length} active)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className={`flex items-center ${CONTROL_THEMES.tabRail}`}>
                    {[1, 2, 3, 4, 5].map((t) => {
                      const tierTokens = TIER_THEMES[t];
                      const active = galleryTier === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setGalleryTier(t)}
                          className={`h-7 px-2 rounded-md text-[11px] transition-colors cursor-pointer ${TYPOGRAPHY_THEMES.numericValue} ${
                            active
                              ? `${CONTROL_THEMES.tabActive} ${tierTokens.text}`
                              : CONTROL_THEMES.tabInactive
                          }`}
                        >
                          T{t}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    aria-label="Close Crest Gallery"
                    onClick={() => setIsGalleryOpen(false)}
                    className={CONTROL_THEMES.dismissBtn}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div className="p-3.5 sm:p-5 overflow-y-auto custom-scrollbar flex flex-col gap-3">
                {crestProjectIds.map((projId) => {
                  const shapes = projId === 'wildcard' ? (['wildcard'] as const) : STANDARD_SHAPES;
                  return (
                    <div
                      key={projId}
                      className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${SURFACE_THEMES.well}`}
                    >
                      <span className={`${TYPOGRAPHY_THEMES.cardTitle} text-sm capitalize min-w-[130px]`}>
                        {projId}
                      </span>

                      <div className="grid grid-cols-4 gap-2.5 sm:gap-3 flex-1 max-w-md">
                        {shapes.map((shape) => (
                          <div key={shape} className="w-16 sm:w-20 mx-auto">
                            <BadgeCard
                              tier={galleryTier}
                              projectId={projId}
                              shape={shape}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </aside>
  );
}