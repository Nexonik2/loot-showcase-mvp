// src/components/gacha/AffiliationBiasSelector.tsx

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  type PackType,
  type BadgeShape,
  PACK_CONFIGS,
  STANDARD_SHAPES,
  LOOT_PROJECTS,
} from '@/store/useShowcaseStore';
import { THEME } from './gachaTheme';
import { PACK_VISUAL_THEMES, SURFACE_THEMES, CONTROL_THEMES, TYPOGRAPHY_THEMES } from '@/lib/theme';
import { ChevronDown } from 'lucide-react';
import { ProjectCrestIcon } from '@/components/ui/ReliquaryIcons';

interface AffiliationBiasSelectorProps {
  activePackType: PackType;
  selectedShapeBias?: BadgeShape;
  selectedProjectBias?: string;
  onSelectShapeBias: (shape?: BadgeShape) => void;
  onSelectProjectBias: (project?: string) => void;
}

const formatLabel = (raw: string): string =>
  raw
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

export default function AffiliationBiasSelector({
  activePackType,
  selectedShapeBias,
  selectedProjectBias,
  onSelectShapeBias,
  onSelectProjectBias,
}: AffiliationBiasSelectorProps) {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const theme = THEME[activePackType];
  const packVis = PACK_VISUAL_THEMES[activePackType];

  if (activePackType === 'explorer') {
    const totalShapes = STANDARD_SHAPES.length;
    const biasPct = PACK_CONFIGS[activePackType].biasPct;
    const evenPct = (100 / totalShapes).toFixed(0);
    const otherPct = ((100 - biasPct) / Math.max(1, totalShapes - 1)).toFixed(1);

    const oddsSummary = selectedShapeBias
      ? `${biasPct}% ${formatLabel(selectedShapeBias)} · ${otherPct}% Other`
      : `Even ${evenPct}% Each`;

    return (
      <div className={`w-full overflow-hidden shrink-0 ${SURFACE_THEMES.well}`}>
        {/* Clickable Accordion Header */}
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-neutral-400 hover:bg-obsidian-850/60 transition-colors cursor-pointer"
        >
          <span className={`flex items-center gap-2 text-xs sm:text-sm shrink-0 ${TYPOGRAPHY_THEMES.cardTitle}`}>
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: packVis.accent }}
            />
            <span>Shape Bias</span>
          </span>

          <div className="flex items-center gap-2 min-w-0">
            <span className={`text-[10px] sm:text-[11px] text-neutral-300 font-medium truncate ${TYPOGRAPHY_THEMES.numericValue}`}>
              {oddsSummary}
            </span>
            <ChevronDown
              size={14}
              className={`text-neutral-500 shrink-0 transition-transform duration-200 ${
                isExpanded ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </div>
        </button>

        {/* Collapsible Button Grid */}
        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeInOut' }}
              className="overflow-hidden"
            >
              <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3 pt-1.5 border-t border-bronze-bright/12 grid grid-cols-5 gap-1.5 sm:gap-2 text-xs w-full">
                <button
                  type="button"
                  onClick={() => onSelectShapeBias(undefined)}
                  className={`py-1.5 px-1 flex flex-col items-center justify-center rounded-lg border transition-all cursor-pointer ${
                    !selectedShapeBias
                      ? theme.chipActive
                      : CONTROL_THEMES.chipIdle
                  }`}
                >
                  <span className="font-bold text-[11px] sm:text-xs">None</span>
                  <span className={`text-[9px] opacity-75 font-medium ${TYPOGRAPHY_THEMES.numericValue}`}>Even</span>
                </button>

                {STANDARD_SHAPES.map((shape) => {
                  const isTarget = selectedShapeBias === shape;
                  const odds = selectedShapeBias
                    ? isTarget
                      ? `${biasPct.toFixed(1)}%`
                      : `${otherPct}%`
                    : `${(100 / totalShapes).toFixed(1)}%`;

                  return (
                    <button
                      type="button"
                      key={shape}
                      onClick={() => onSelectShapeBias(shape)}
                      className={`py-1.5 px-1 flex flex-col items-center justify-center rounded-lg border transition-all cursor-pointer ${
                        isTarget
                          ? theme.chipActive
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      <span className="capitalize font-bold text-[11px] sm:text-xs truncate max-w-full">
                        {shape}
                      </span>
                      <span
                        className={`text-[9px] font-medium ${TYPOGRAPHY_THEMES.numericValue} ${
                          isTarget ? theme.text : 'opacity-75'
                        }`}
                      >
                        {odds}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  if (activePackType === 'degen' || activePackType === 'adventurer') {
    const totalProjects = LOOT_PROJECTS.length;
    const biasPct = PACK_CONFIGS[activePackType].biasPct;
    const evenPct = (100 / totalProjects).toFixed(1);
    const otherPct = ((100 - biasPct) / Math.max(1, totalProjects - 1)).toFixed(1);

    const oddsSummary = selectedProjectBias
      ? `${biasPct}% ${formatLabel(selectedProjectBias)} · ${otherPct}% Other`
      : `Even ${evenPct}% Each`;

    return (
      <div className={`w-full overflow-hidden shrink-0 ${SURFACE_THEMES.well}`}>
        {/* Clickable Accordion Header */}
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-neutral-400 hover:bg-obsidian-850/60 transition-colors cursor-pointer"
        >
          <span className={`flex items-center gap-2 text-xs sm:text-sm shrink-0 ${TYPOGRAPHY_THEMES.cardTitle}`}>
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: packVis.accent }}
            />
            <span>Project Bias</span>
          </span>

          <div className="flex items-center gap-2 min-w-0">
            <span className={`text-[10px] sm:text-[11px] text-neutral-300 font-medium truncate ${TYPOGRAPHY_THEMES.numericValue}`}>
              {oddsSummary}
            </span>
            <ChevronDown
              size={14}
              className={`text-neutral-500 shrink-0 transition-transform duration-200 ${
                isExpanded ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </div>
        </button>

        {/* Collapsible Multi-Row Grid (Handles 8+ derivatives cleanly) */}
        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeInOut' }}
              className="overflow-hidden"
            >
              <div className="px-2.5 sm:px-3 pb-2.5 sm:pb-3 pt-1.5 border-t border-bronze-bright/12 grid grid-cols-3 sm:grid-cols-5 gap-1.5 sm:gap-2 text-xs w-full max-h-36 sm:max-h-40 overflow-y-auto custom-scrollbar">
                <button
                  type="button"
                  onClick={() => onSelectProjectBias(undefined)}
                  className={`py-1.5 px-1.5 flex flex-col items-center justify-center rounded-lg border transition-all cursor-pointer ${
                    !selectedProjectBias
                      ? theme.chipActive
                      : CONTROL_THEMES.chipIdle
                  }`}
                >
                  <span className="font-bold text-[11px] sm:text-xs">None</span>
                  <span className={`text-[9px] opacity-75 font-medium ${TYPOGRAPHY_THEMES.numericValue}`}>Even</span>
                </button>

                {LOOT_PROJECTS.map((proj) => {
                  const isTarget = selectedProjectBias === proj;
                  const odds = selectedProjectBias
                    ? isTarget
                      ? `${biasPct.toFixed(1)}%`
                      : `${otherPct}%`
                    : `${evenPct}%`;

                  return (
                    <button
                      type="button"
                      key={proj}
                      onClick={() => onSelectProjectBias(proj)}
                      className={`py-1.5 px-1.5 flex flex-col items-center justify-center rounded-lg border transition-all cursor-pointer ${
                        isTarget
                          ? theme.chipActive
                          : CONTROL_THEMES.chipIdle
                      }`}
                    >
                      <span className="inline-flex items-center justify-center gap-1 capitalize font-bold text-[11px] sm:text-xs max-w-full">
                        <ProjectCrestIcon projectId={proj} size={12} className="shrink-0" />
                        <span className="truncate">{proj}</span>
                      </span>
                      <span
                        className={`text-[9px] font-medium ${TYPOGRAPHY_THEMES.numericValue} ${
                          isTarget ? theme.text : 'opacity-75'
                        }`}
                      >
                        {odds}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return null;
}