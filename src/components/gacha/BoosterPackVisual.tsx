// src/components/gacha/BoosterPackVisual.tsx

import React, { useId } from 'react';
import type { PackType } from '@/store/useShowcaseStore';
import { PACK_VISUAL_THEMES } from '@/lib/theme';

interface BoosterPackVisualProps {
  packType: PackType;
  size?: 'sm' | 'lg';
  count?: number;
  dimmed?: boolean;
  hideSubtitle?: boolean;
  onClick?: () => void;
}

export function PackCrestSvg({
  packType,
  color,
  className = 'w-6 h-6',
}: {
  packType: PackType;
  color: string;
  className?: string;
}) {
  if (packType === 'explorer') {
    // Celestial Astrolabe / 4-Point Compass Rose
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        <circle cx="24" cy="24" r="17" stroke={color} strokeWidth="2" strokeOpacity="0.45" />
        <circle cx="24" cy="24" r="11.5" stroke={color} strokeWidth="1.5" strokeDasharray="3 3" strokeOpacity="0.7" />
        <path
          d="M 24 4 L 27.8 20.2 L 44 24 L 27.8 27.8 L 24 44 L 20.2 27.8 L 4 24 L 20.2 20.2 Z"
          fill={color}
          fillOpacity="0.22"
          stroke={color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="24" r="3.2" fill={color} />
      </svg>
    );
  }

  if (packType === 'adventurer') {
    // Heraldic Shield & Crossed Blades
    return (
      <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
        {/* Crossed Blades */}
        <path
          d="M 10 10 L 38 38 M 38 10 L 10 38"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeOpacity="0.75"
        />
        <path
          d="M 12 16 L 16 12 M 36 16 L 32 12"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* Central Shield */}
        <path
          d="M 24 9 L 36 14 V 25 C 36 33 24 40 24 40 C 24 40 12 33 12 25 V 14 Z"
          fill="#09090b"
          fillOpacity="0.85"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M 24 14.5 L 30.5 17.5 V 24.5 C 30.5 29.2 24 33.8 24 33.8 C 24 33.8 17.5 29.2 17.5 24.5 V 17.5 Z"
          fill={color}
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="1.2"
        />
      </svg>
    );
  }

  // Degen: Crowned Arcane Faceted Seal with Double Filigree
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      {/* Crown */}
      <path
        d="M 14 15 L 17 7 L 24 12 L 31 7 L 34 15 Z"
        fill={color}
        fillOpacity="0.32"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Outer Arcane Diamond */}
      <path
        d="M 24 17 L 39 29 L 24 42 L 9 29 Z"
        fill={color}
        fillOpacity="0.2"
        stroke={color}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Inner Facet */}
      <path
        d="M 24 21.5 L 33 29 L 24 37.5 L 15 29 Z"
        fill={color}
        fillOpacity="0.35"
        stroke={color}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="29.5" r="2.2" fill="#ffffff" fillOpacity="0.9" />
    </svg>
  );
}

export function FoilCrimpStrip({
  position,
  accent,
  compact = false,
}: {
  position: 'top' | 'bottom';
  accent: string;
  compact?: boolean;
}) {
  const rawId = useId();
  const patternId = `crimp-${position}-${rawId.replace(/:/g, '')}`;

  return (
    <div
      className={`relative z-10 w-full overflow-hidden shrink-0 ${
        compact ? 'h-2' : 'h-3.5 sm:h-4'
      } ${position === 'top' ? 'border-b border-black/60' : 'border-t border-black/60'}`}
    >
      <svg className="w-full h-full block" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <pattern id={patternId} width="6" height="16" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="2.5" height="16" fill="rgba(255,255,255,0.12)" />
            <rect x="2.5" y="0" width="3.5" height="16" fill="rgba(0,0,0,0.35)" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
        <line
          x1="0"
          y1={position === 'top' ? '96%' : '4%'}
          x2="100%"
          y2={position === 'top' ? '96%' : '4%'}
          stroke={accent}
          strokeOpacity="0.45"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
}

export default function BoosterPackVisual({
  packType,
  size = 'lg',
  count,
  dimmed = false,
  hideSubtitle = false,
  onClick,
}: BoosterPackVisualProps) {
  const packVis = PACK_VISUAL_THEMES[packType];
  const isSmall = size === 'sm';

  return (
    <div
      onClick={onClick}
      className={`relative select-none shrink-0 ${
        isSmall ? 'w-14 h-[76px] sm:w-16 sm:h-[86px]' : 'w-36 h-52 sm:w-44 sm:h-60'
      } ${onClick ? 'cursor-pointer hover:scale-105 transition-transform' : ''}`}
    >
      {/* Optional Corner Stash Pill (Used in Packs Inventory) */}
      {typeof count === 'number' && (
        <span
          className={`absolute -top-2 -right-2 z-20 font-mono font-extrabold leading-none rounded-full border shadow-md ${
            isSmall ? 'text-[11px] px-1.5 py-0.5' : 'text-xs px-2 py-0.5'
          } ${
            count > 0
              ? packVis.badge
              : 'bg-obsidian-950 border-bronze-bright/20 text-neutral-400'
          }`}
        >
          x{count}
        </span>
      )}

      {/* Metallic Foil Wrapper Body */}
      <div
        className={`ui-keep-dark relative w-full h-full border border-white/15 flex flex-col items-center justify-between overflow-hidden transition-opacity ${
          isSmall ? 'rounded-xl shadow-lg' : 'rounded-2xl shadow-2xl'
        } ${dimmed ? 'opacity-65' : 'opacity-100'}`}
        style={{
          boxShadow: dimmed
            ? 'none'
            : `0 0 ${isSmall ? '14px' : '28px'} ${packVis.glow}`,
        }}
      >
        {/* Base Foil Gradient */}
        <div className={`absolute inset-0 bg-gradient-to-b ${packVis.gradient} opacity-95`} />

        {/* Vertical Metallic Specular Bands */}
        <div
          className="absolute inset-0 pointer-events-none opacity-40"
          style={{
            background:
              'linear-gradient(90deg, rgba(0,0,0,0.35) 0%, rgba(255,255,255,0.14) 22%, rgba(0,0,0,0.08) 48%, rgba(255,255,255,0.18) 76%, rgba(0,0,0,0.4) 100%)',
          }}
        />

        {/* Subtle Inner Hairline Frame */}
        <div
          className={`absolute pointer-events-none border border-white/10 ${
            isSmall ? 'inset-1 rounded-lg' : 'inset-2 rounded-xl'
          }`}
        />

        {/* GPU Holographic Sheen Sweep */}
        {!dimmed && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <div
              className="animate-pack-sheen w-1/2 h-[140%] -top-[20%] relative"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%)',
              }}
            />
          </div>
        )}

        {/* Top Serrated Foil Crimp */}
        <FoilCrimpStrip position="top" accent={packVis.accent} compact={isSmall} />

        {/* Center Crest */}
        <div className="relative z-10 flex flex-col items-center my-auto px-1.5">
          <div
            className={`border bg-black/55 backdrop-blur-xs flex items-center justify-center shadow-inner ${
              isSmall
                ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg'
                : 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl mb-2'
            }`}
            style={{
              borderColor: packVis.accent,
              boxShadow: `inset 0 0 12px ${packVis.accentSoft}`,
            }}
          >
            <PackCrestSvg
              packType={packType}
              color={packVis.accent}
              className={isSmall ? 'w-5 h-5' : 'w-9 h-9 sm:w-10 sm:h-10'}
            />
          </div>

          {!isSmall && (
            <>
              <span className="font-extrabold text-xs sm:text-sm uppercase tracking-wider text-neutral-100 drop-shadow-sm">
                {packVis.title}
              </span>
              {!hideSubtitle && (
                <span className="text-[9px] sm:text-[10px] font-mono tracking-widest text-neutral-300/80 mt-0.5">
                  5 BADGES
                </span>
              )}
            </>
          )}
        </div>

        {/* Bottom Serrated Foil Crimp */}
        <FoilCrimpStrip position="bottom" accent={packVis.accent} compact={isSmall} />
      </div>
    </div>
  );
}
