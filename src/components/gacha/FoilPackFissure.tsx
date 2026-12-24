// src/components/gacha/FoilPackFissure.tsx

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { PackType } from '@/store/useShowcaseStore';
import { PACK_VISUAL_THEMES } from '@/lib/theme';
import { FoilCrimpStrip, PackCrestSvg } from './BoosterPackVisual';
import { RARITY_FX_PALETTES, type RevealRarityLevel } from './gachaRarity';

interface FoilPackFissureProps {
  packType: PackType;
  tapCount: number; // 0 = intact, 1 = top rip, 2 = struggle & white crack, 3 = contract & rarity color shift, 4 = instant breach
  rarityLevel?: RevealRarityLevel;
  batchCount?: number;
  isInteractive?: boolean;
  isChargingTension?: boolean;
  onTap?: () => void;
  disabled?: boolean;
}

const CLIP_LEFT =
  'polygon(0% 0%, 50% 0%, 51.4% 11%, 49.1% 22%, 51.2% 35%, 48.6% 48%, 51.5% 61%, 49.2% 74%, 50.8% 87%, 50% 100%, 0% 100%)';
const CLIP_RIGHT =
  'polygon(50% 0%, 100% 0%, 100% 100%, 50% 100%, 50.8% 87%, 49.2% 74%, 51.5% 61%, 48.6% 48%, 51.2% 35%, 49.1% 22%, 51.4% 11%)';
const SEAM_EDGE_POINTS =
  '100,3 102.8,28.6 98.2,57.2 102.4,91 97.2,124.8 103,158.6 98.4,192.4 101.6,226.2 100,255';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(255, 255, 255, ${alpha})`;
}

interface PouchFaceProps {
  packType: PackType;
  cfg: (typeof PACK_VISUAL_THEMES)[PackType];
  batchCount: number;
  isBatch: boolean;
}

function PouchFace({ packType, cfg, batchCount, isBatch }: PouchFaceProps) {
  return (
    <>
      <div className="absolute inset-0 bg-[#09090b]" />
      <div className={`absolute inset-0 bg-gradient-to-b ${cfg.gradient} opacity-95`} />
      <div
        className="absolute inset-0 pointer-events-none opacity-45"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.35) 0%, rgba(255,255,255,0.16) 24%, rgba(0,0,0,0.08) 50%, rgba(255,255,255,0.18) 76%, rgba(0,0,0,0.4) 100%)',
        }}
      />

      {/* Holographic Sheen */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div
          className="animate-pack-sheen w-1/2 h-[140%] -top-[20%] relative"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%)',
          }}
        />
      </div>

      {/* Center Tier Crest & Label */}
      <div className="relative z-10 flex flex-col items-center text-center my-auto px-2">
        <div
          className="w-16 h-16 rounded-2xl border bg-black/55 backdrop-blur-xs flex items-center justify-center mb-2 shadow-inner"
          style={{
            borderColor: cfg.accent,
            boxShadow: `inset 0 0 14px ${cfg.accentSoft}`,
          }}
        >
          <PackCrestSvg packType={packType} color={cfg.accent} className="w-10 h-10" />
        </div>
        <span className="font-black text-sm tracking-wider uppercase text-neutral-100 drop-shadow-md">
          {cfg.title}
        </span>
        <span className="text-[10px] font-mono tracking-widest text-neutral-300/80 mt-0.5">
          {isBatch ? `${batchCount}x PACKS` : '5 BADGES'}
        </span>
      </div>

      <FoilCrimpStrip position="bottom" accent={cfg.accent} />
    </>
  );
}

function SeamBacklightOverlay({ coreColor, accentColor }: { coreColor: string; accentColor: string }) {
  return (
    <svg
      viewBox="0 0 200 260"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-20 mix-blend-screen"
    >
      <polyline
        points={SEAM_EDGE_POINTS}
        fill="none"
        stroke={accentColor}
        strokeWidth="9"
        strokeOpacity="0.38"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={SEAM_EDGE_POINTS}
        fill="none"
        stroke={coreColor}
        strokeWidth="4"
        strokeOpacity="0.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={SEAM_EDGE_POINTS}
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.5"
        strokeOpacity="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const PRIMARY_RAY_MASK =
  'radial-gradient(closest-side, rgba(0,0,0,1) 0%, rgba(0,0,0,0.8) 26%, rgba(0,0,0,0.32) 56%, rgba(0,0,0,0.05) 82%, transparent 100%)';
const SECONDARY_RAY_MASK =
  'radial-gradient(closest-side, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.48) 32%, rgba(0,0,0,0.1) 66%, transparent 100%)';

function UnboxedConicRays({
  coreColor,
  accentColor,
  isContracting,
  isBreach,
  shouldReduceMotion,
}: {
  coreColor: string;
  accentColor: string;
  isContracting: boolean;
  isBreach: boolean;
  shouldReduceMotion: boolean | null;
}) {
  const accentVertical = hexToRgba(accentColor, 0.56);
  const accentDiag = hexToRgba(accentColor, 0.38);
  const accentSide = hexToRgba(accentColor, 0.16);
  const coreVertical = hexToRgba(coreColor, 0.88);
  const coreDiag = hexToRgba(coreColor, 0.66);
  const coreSide = hexToRgba(coreColor, 0.3);
  const fineCore = hexToRgba(coreColor, 0.58);

  // Fissure-weighted asymmetric conic shafts: brightest along top/bottom vertical crack & diagonals, sparser laterally
  const primaryConicGradient = `conic-gradient(from 0deg at 50% 50%,
    ${coreVertical} 0deg, ${accentVertical} 10deg, transparent 18deg,
    transparent 38deg, ${accentDiag} 44deg, ${coreDiag} 49deg, ${accentDiag} 54deg, transparent 60deg,
    transparent 84deg, ${accentSide} 88deg, ${coreSide} 90deg, ${accentSide} 92deg, transparent 96deg,
    transparent 120deg, ${accentDiag} 126deg, ${coreDiag} 131deg, ${accentDiag} 136deg, transparent 142deg,
    transparent 162deg, ${accentVertical} 170deg, ${coreVertical} 180deg, ${accentVertical} 190deg, transparent 198deg,
    transparent 218deg, ${accentDiag} 224deg, ${coreDiag} 229deg, ${accentDiag} 234deg, transparent 240deg,
    transparent 264deg, ${accentSide} 268deg, ${coreSide} 270deg, ${accentSide} 272deg, transparent 276deg,
    transparent 300deg, ${accentDiag} 306deg, ${coreDiag} 311deg, ${accentDiag} 316deg, transparent 322deg,
    transparent 344deg, ${accentVertical} 352deg, ${coreVertical} 360deg
  )`;

  // Counter-rotating fine highlight needles weighted toward vertical & diagonal trajectories
  const secondaryConicGradient = `conic-gradient(from 8deg at 50% 50%,
    transparent 0deg, ${fineCore} 4deg, rgba(255,255,255,0.88) 7deg, ${fineCore} 10deg, transparent 15deg,
    transparent 32deg, ${fineCore} 36deg, rgba(255,255,255,0.8) 39deg, ${fineCore} 42deg, transparent 48deg,
    transparent 132deg, ${fineCore} 136deg, rgba(255,255,255,0.8) 139deg, ${fineCore} 142deg, transparent 148deg,
    transparent 168deg, ${fineCore} 173deg, rgba(255,255,255,0.9) 177deg, ${fineCore} 181deg, transparent 187deg,
    transparent 212deg, ${fineCore} 216deg, rgba(255,255,255,0.8) 219deg, ${fineCore} 222deg, transparent 228deg,
    transparent 312deg, ${fineCore} 316deg, rgba(255,255,255,0.84) 319deg, ${fineCore} 322deg, transparent 328deg
  )`;

  return (
    <div className="relative w-full h-full flex items-center justify-center">
      {/* Layer 1: Primary Soft Conic Starburst (fades naturally into stage backdrop) */}
      <motion.div
        animate={shouldReduceMotion ? undefined : { rotate: [0, 360] }}
        transition={
          shouldReduceMotion ? undefined : { duration: 28, ease: 'linear', repeat: Infinity }
        }
        className="absolute inset-0"
        style={{
          background: primaryConicGradient,
          WebkitMaskImage: PRIMARY_RAY_MASK,
          maskImage: PRIMARY_RAY_MASK,
          willChange: 'transform',
        }}
      />

      {/* Layer 2: Secondary Counter-Rotating Fine Rays */}
      <motion.div
        animate={shouldReduceMotion ? undefined : { rotate: [0, -360] }}
        transition={
          shouldReduceMotion ? undefined : { duration: 36, ease: 'linear', repeat: Infinity }
        }
        className="absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: isContracting || isBreach ? 0.72 : 0.24,
          background: secondaryConicGradient,
          WebkitMaskImage: SECONDARY_RAY_MASK,
          maskImage: SECONDARY_RAY_MASK,
          willChange: 'transform, opacity',
        }}
      />
    </div>
  );
}

function SeamBloomAndSpine({
  coreColor,
  accentColor,
}: {
  coreColor: string;
  accentColor: string;
}) {
  return (
    <div className="relative w-full h-full flex items-center justify-center">
      {/* Tight Elliptical Seam Bloom Wash */}
      <div
        className="absolute w-[150px] h-[230px] sm:w-[175px] sm:h-[244px]"
        style={{
          background: `radial-gradient(ellipse 28% 48% at 50% 50%, rgba(255,255,255,0.88) 0%, ${hexToRgba(
            coreColor,
            0.62
          )} 28%, ${hexToRgba(accentColor, 0.26)} 56%, transparent 100%)`,
        }}
      />

      {/* Crisp Vertical Fissure Light Spine */}
      <div
        className="absolute w-10 h-full"
        style={{
          background: `radial-gradient(ellipse 50% 50% at 50% 50%, rgba(255,255,255,0.92) 0%, ${hexToRgba(
            coreColor,
            0.72
          )} 22%, ${hexToRgba(accentColor, 0.36)} 54%, transparent 100%)`,
        }}
      />
    </div>
  );
}

function HorizontalAnamorphicFlare({
  coreColor,
  accentColor,
  isContracting,
  isBreach,
  isInteractive,
  shouldReduceMotion,
}: {
  coreColor: string;
  accentColor: string;
  isContracting: boolean;
  isBreach: boolean;
  isInteractive: boolean;
  shouldReduceMotion: boolean | null;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scaleX: 0.35 }}
      animate={
        isBreach
          ? { opacity: 1, scaleX: 1.12 }
          : isContracting && isInteractive && !shouldReduceMotion
            ? { opacity: [0.78, 1, 0.78], scaleX: [0.94, 1.12, 0.94] }
            : { opacity: [0, 0.96, 0.78, 1], scaleX: [0.35, 1.05, 0.94, 1.12] }
      }
      transition={
        isBreach
          ? { duration: 0.14, ease: 'easeOut' }
          : isContracting && isInteractive && !shouldReduceMotion
            ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.28, ease: 'easeOut' }
      }
      className="relative w-full h-full flex items-center justify-center"
      style={{ willChange: 'transform, opacity' }}
    >
      {/* Wide soft horizontal aura */}
      <div
        className="absolute h-9 w-[220px] sm:w-[280px]"
        style={{
          background: `radial-gradient(ellipse 50% 50% at 50% 50%, #ffffff 0%, ${coreColor} 24%, ${hexToRgba(
            accentColor,
            0.65
          )} 55%, transparent 100%)`,
        }}
      />
      {/* Razor-thin horizontal streak */}
      <div
        className="absolute h-[3px] w-[260px] sm:w-[320px] rounded-full"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${accentColor} 18%, #ffffff 50%, ${accentColor} 82%, transparent 100%)`,
        }}
      />
      {/* Hot central focal core */}
      <div
        className="absolute w-14 h-14 rounded-full"
        style={{
          background: `radial-gradient(closest-side, #ffffff 0%, ${coreColor} 38%, transparent 100%)`,
        }}
      />
    </motion.div>
  );
}

function ArcaneSealHalo({ accentColor, coreColor }: { accentColor: string; coreColor: string }) {
  const ticks = [0, 45, 90, 135, 180, 225, 270, 315];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.35, rotate: 0 }}
      animate={{ opacity: [0, 0.72, 0], scale: [0.35, 1.42], rotate: [0, 42] }}
      transition={{ duration: 0.78, ease: [0.16, 1, 0.3, 1] }}
      className="w-72 h-72 sm:w-80 sm:h-80 pointer-events-none flex items-center justify-center"
      style={{ willChange: 'transform, opacity' }}
    >
      <svg viewBox="0 0 100 100" fill="none" className="w-full h-full" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="46"
          stroke={accentColor}
          strokeWidth="0.9"
          strokeOpacity="0.8"
        />
        <circle
          cx="50"
          cy="50"
          r="38"
          stroke={coreColor}
          strokeWidth="0.8"
          strokeDasharray="3.5 3.5"
          strokeOpacity="0.75"
        />
        <path
          d="M 50 10 L 58 42 L 90 50 L 58 58 L 50 90 L 42 58 L 10 50 L 42 42 Z"
          stroke="#ffffff"
          strokeWidth="0.8"
          strokeOpacity="0.85"
          strokeLinejoin="round"
        />
        <path
          d="M 22 22 L 46 44 L 78 22 L 56 46 L 78 78 L 54 56 L 22 78 L 44 54 Z"
          stroke={accentColor}
          strokeWidth="0.7"
          strokeOpacity="0.65"
          strokeLinejoin="round"
        />
        {ticks.map((deg) => (
          <line
            key={deg}
            x1="50"
            y1="2"
            x2="50"
            y2="7.5"
            stroke={coreColor}
            strokeWidth="1.1"
            strokeOpacity="0.85"
            transform={`rotate(${deg} 50 50)`}
          />
        ))}
      </svg>
    </motion.div>
  );
}

export default function FoilPackFissure({
  packType,
  tapCount,
  rarityLevel = 'common',
  batchCount = 1,
  isInteractive = false,
  isChargingTension = false,
  onTap,
  disabled = false,
}: FoilPackFissureProps) {
  const cfg = PACK_VISUAL_THEMES[packType];
  const rarityFx = RARITY_FX_PALETTES[rarityLevel];
  const shouldReduceMotion = useReducedMotion();
  const isTopRipped = tapCount >= 1;
  const isSplitPeel = tapCount >= 2;
  const isContracting = tapCount === 3;
  const isBreach = tapCount >= 4;
  const isBatch = batchCount > 1;
  const isHighHit = rarityLevel === 'epic' || rarityLevel === 'wildcard';

  // Beat 2 always opens with neutral white light; Beat 3+ shifts into the true highest rarity inside
  const activeFx = tapCount >= 3 ? rarityFx : RARITY_FX_PALETTES.common;

  const handleTap = () => {
    if (disabled || !onTap) return;
    onTap();
  };

  const getContainerMotion = () => {
    if (tapCount === 1) {
      return {
        opacity: 1,
        y: 0,
        scaleX: 1.02,
        scaleY: 1.02,
        rotate: [0, -0.9, 0.9, 0],
        transition: { duration: 0.22 },
      };
    }
    if (tapCount === 2) {
      // Initial struggle shudder as the foil barely parts into a narrow white slit
      return {
        opacity: 1,
        y: 0,
        x: [0, -1.3, 1.3, -0.9, 0],
        scaleX: [1.02, 1.03, 1.02, 1.03, 1.02],
        scaleY: [1.02, 1.01, 1.02, 1.01, 1.02],
        transition: { duration: 0.36, times: [0, 0.22, 0.38, 0.52, 1] },
      };
    }
    if (isContracting) {
      // Uniform crouched containment + outward pressure pulses fighting against the clamped seam
      if (isHighHit) {
        return {
          opacity: 1,
          y: 0,
          scaleX: [0.92, 0.99, 0.9, 1.0, 0.91],
          scaleY: [0.92, 0.99, 0.9, 1.0, 0.91],
          x: [0, -2.5, 2.5, -2.0, 2.0],
          transition: {
            duration: 0.34,
            repeat: shouldReduceMotion ? 0 : Infinity,
            repeatType: 'reverse' as const,
          },
        };
      }
      if (rarityLevel === 'uncommon' || rarityLevel === 'rare') {
        if (isInteractive && !shouldReduceMotion) {
          return {
            opacity: 1,
            y: 0,
            scaleX: [0.91, 0.965, 0.91],
            scaleY: [0.91, 0.965, 0.91],
            x: [0, -1.2, 1.2, 0],
            transition: { duration: 0.56, repeat: Infinity, ease: 'easeInOut' as const },
          };
        }
        return {
          opacity: 1,
          y: 0,
          scaleX: [1.02, 0.92, 0.97, 0.9, 0.98, 0.91],
          scaleY: [1.02, 0.92, 0.97, 0.9, 0.98, 0.91],
          x: [0, -1.2, 1.2, -1.5, 1.5, 0],
          transition: {
            duration: 0.44,
            times: [0, 0.24, 0.44, 0.64, 0.84, 1],
            ease: 'easeInOut' as const,
          },
        };
      }
      if (isInteractive && !shouldReduceMotion) {
        return {
          opacity: 1,
          y: 0,
          scaleX: [0.91, 0.945, 0.91],
          scaleY: [0.91, 0.945, 0.91],
          x: 0,
          transition: { duration: 0.85, repeat: Infinity, ease: 'easeInOut' as const },
        };
      }
      return {
        opacity: 1,
        y: 0,
        scaleX: [1.02, 0.93, 0.96, 0.91],
        scaleY: [1.02, 0.93, 0.96, 0.91],
        x: 0,
        transition: { duration: 0.32, times: [0, 0.4, 0.7, 1], ease: 'easeInOut' as const },
      };
    }
    if (isBreach) {
      // Violent outward snap from clamped containment
      return {
        opacity: 1,
        y: 0,
        scaleX: [0.91, 1.18],
        scaleY: [0.91, 1.12],
        x: 0,
        transition: { duration: 0.22, ease: 'easeOut' as const },
      };
    }
    return {
      opacity: 1,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      x: 0,
      rotate: 0,
      transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const },
    };
  };

  return (
    <div
      className={`relative flex flex-col items-center select-none ${
        !disabled && onTap ? 'cursor-pointer' : ''
      }`}
      onClick={handleTap}
    >
      {/* Fanned Ghost Foil Silhouettes for Multi-Pack Batch Openings */}
      {isBatch && !isBreach && (
        <>
          <motion.div
            initial={{ opacity: 0, rotate: 0, x: 0 }}
            animate={{
              opacity: isSplitPeel ? 0.55 : 0.42,
              rotate: -8,
              x: -14,
              y: 4,
            }}
            transition={{ duration: 0.25 }}
            className={`absolute inset-0 w-44 h-64 sm:w-48 sm:h-68 rounded-2xl border border-white/15 bg-gradient-to-b ${cfg.gradient} pointer-events-none`}
            style={{ willChange: 'transform, opacity' }}
          />
          <motion.div
            initial={{ opacity: 0, rotate: 0, x: 0 }}
            animate={{
              opacity: isSplitPeel ? 0.55 : 0.42,
              rotate: 8,
              x: 14,
              y: 4,
            }}
            transition={{ duration: 0.25 }}
            className={`absolute inset-0 w-44 h-64 sm:w-48 sm:h-68 rounded-2xl border border-white/15 bg-gradient-to-b ${cfg.gradient} pointer-events-none`}
            style={{ willChange: 'transform, opacity' }}
          />
        </>
      )}

      {/* Tactile Press Squeeze + Idle Levitation/Tension Wrapper */}
      <motion.div
        whileTap={
          isInteractive && !isBreach && !shouldReduceMotion ? { scale: 0.96 } : undefined
        }
        transition={{ duration: 0.08 }}
        style={{ willChange: 'transform' }}
      >
        <motion.div
          animate={
            isInteractive && tapCount === 0 && !shouldReduceMotion
              ? { y: [0, -5, 0], rotate: [-0.6, 0.6, -0.6], scaleX: 1, scaleY: 1, x: 0 }
              : isChargingTension && tapCount === 2 && !shouldReduceMotion
                ? {
                    x: [0, -1.8, 1.8, -1.2, 1.2, 0],
                    scaleX: [1.015, 1.045, 1.02, 1.05, 1.015],
                    scaleY: [1.015, 1.038, 1.02, 1.04, 1.015],
                    y: [0, -1.5, 0],
                    rotate: 0,
                  }
                : isInteractive && tapCount === 2 && !shouldReduceMotion
                  ? {
                      scaleX: [1.015, 1.032, 1.015],
                      scaleY: [1.015, 1.028, 1.015],
                      y: [0, -2, 0],
                      rotate: 0,
                      x: 0,
                    }
                  : { y: 0, rotate: 0, scaleX: 1, scaleY: 1, x: 0 }
          }
          transition={
            isInteractive && tapCount === 0 && !shouldReduceMotion
              ? { duration: 2.8, ease: 'easeInOut', repeat: Infinity }
              : isChargingTension && tapCount === 2 && !shouldReduceMotion
                ? { duration: 0.55, repeat: Infinity, ease: 'easeInOut', delay: 0.36 }
                : isInteractive && tapCount === 2 && !shouldReduceMotion
                  ? { duration: 1.45, repeat: Infinity, ease: 'easeInOut', delay: 0.36 }
                  : { duration: 0.16, ease: 'easeOut' }
          }
          style={{ willChange: 'transform' }}
        >
          {/* Main Foil Pack Wrapper */}
          <motion.div
            initial={
              shouldReduceMotion ? false : { opacity: 0, y: 24, scaleX: 0.82, scaleY: 0.82 }
            }
            animate={getContainerMotion()}
            className="relative z-10 w-44 h-64 sm:w-48 sm:h-68 flex flex-col items-center justify-between overflow-visible"
            style={{ willChange: 'transform, opacity' }}
          >
        {/* Fast Left-to-Right Cutting Glint Across Seam on Beat 1 */}
        {tapCount === 1 && (
          <div className="absolute top-3.5 sm:top-4 -left-3 -right-3 h-1 overflow-hidden pointer-events-none z-40">
            <motion.div
              initial={{ x: '-110%', opacity: 0.95 }}
              animate={{ x: '115%', opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="w-2/3 h-full rounded-full"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${cfg.fissureCore} 50%, #ffffff 85%, transparent 100%)`,
                willChange: 'transform, opacity',
              }}
            />
          </div>
        )}

        {/* Top Tear Flap (Shears off cleanly on Beat 1) */}
        <motion.div
          animate={
            isTopRipped
              ? { x: 34, y: -34, rotate: 14, opacity: 0 }
              : { x: 0, y: 0, rotate: 0, opacity: 1 }
          }
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className={`relative z-20 w-full rounded-t-2xl border-t border-x border-white/15 overflow-hidden bg-gradient-to-b ${cfg.gradient}`}
          style={{ willChange: 'transform, opacity' }}
        >
          <FoilCrimpStrip position="top" accent={cfg.accent} />
        </motion.div>

        {/* Lower Foil Pouch Area */}
        <div className="relative w-full flex-1 overflow-visible">
          {/* Atmospheric Crossfading Back-Glow Behind Lower Foil Pouch (Locked at 50%, 50%) */}
          {(tapCount >= 1 || isInteractive) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-0 flex items-center justify-center"
            >
              <div className="relative w-80 h-96 sm:w-96 sm:h-[26rem] flex items-center justify-center">
                {/* Layer 1: Beat 0 Interactive Breath / Beat 1 Pack Halo */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.68 }}
                  animate={
                    tapCount === 0 && isInteractive && !shouldReduceMotion
                      ? { opacity: [0.22, 0.42, 0.22], scale: [0.76, 0.84, 0.76] }
                      : tapCount === 1
                        ? { opacity: 0.34, scale: 0.72 }
                        : { opacity: 0, scale: 0.78 }
                  }
                  transition={
                    tapCount === 0 && isInteractive && !shouldReduceMotion
                      ? { duration: 2.8, repeat: Infinity, ease: 'easeInOut' }
                      : { duration: 0.3, ease: 'easeOut' }
                  }
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: `radial-gradient(ellipse 50% 52% at 50% 50%, ${cfg.fissureCore} 0%, ${cfg.glow} 42%, transparent 74%)`,
                    willChange: 'transform, opacity',
                  }}
                />

                {/* Layer 2: Beat 2 Neutral White Backlight (Suppressed to prevent Beat 2 edge spill) */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 0, scale: 0.84 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      'radial-gradient(ellipse 50% 52% at 50% 50%, rgba(255,255,255,0.38) 0%, rgba(203,213,225,0.16) 46%, transparent 74%)',
                    willChange: 'transform, opacity',
                  }}
                />

                {/* Layer 3: Beat 3–4 Rarity Atmospheric Aura (Suppressed in Beat 3; fades out only on Beat 4 Breach) */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.82 }}
                  animate={
                    isBreach
                      ? { opacity: [0.65, 0], scale: [0.95, 1.45] }
                      : { opacity: 0, scale: 0.82 }
                  }
                  transition={
                    isBreach
                      ? { duration: 0.3, ease: 'easeOut' }
                      : { duration: 0.24, ease: 'easeOut' }
                  }
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: `radial-gradient(ellipse 54% 54% at 50% 50%, #ffffff 0%, ${rarityFx.core} 18%, ${hexToRgba(
                      rarityFx.accent,
                      0.55
                    )} 44%, ${rarityFx.glow} 66%, transparent 84%)`,
                    willChange: 'transform, opacity',
                  }}
                />
              </div>
            </div>
          )}

          {/* Beat 1 Compact Top Mouth Rim Glow (Crossfades out smoothly on Beat 2) */}
          {isTopRipped && !isBreach && (
            <motion.div
              initial={{ opacity: 0, scale: 0.65 }}
              animate={{
                opacity: isSplitPeel ? 0 : 0.72,
                scale: isSplitPeel ? 0.9 : 1,
              }}
              transition={{ duration: 0.26, ease: 'easeOut' }}
              className="absolute -top-10 left-1/2 -translate-x-1/2 w-44 h-20 pointer-events-none z-10"
              style={{
                transformOrigin: '50% 60%',
                background: `radial-gradient(closest-side, ${cfg.fissureCore} 0%, ${cfg.accent} 34%, transparent 100%)`,
                willChange: 'transform, opacity',
              }}
            />
          )}

          {/* Inverted-Mask Interior Crack Cavity (z-0): oversized horizontally so the opaque jagged foil halves act as the exact tear mask */}
          {isSplitPeel && (
            <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={
                  isBreach
                    ? { opacity: [1, 0] }
                    : isContracting
                      ? { opacity: 1 }
                      : { opacity: [0, 0.55, 0.72, 1] }
                }
                transition={
                  isBreach
                    ? { duration: 0.22, ease: 'easeOut' }
                    : isContracting
                      ? { duration: 0.2, ease: 'easeOut' }
                      : { duration: 0.36, times: [0, 0.22, 0.48, 1], ease: 'easeOut' }
                }
                className="w-full h-full"
                style={{
                  clipPath:
                    tapCount >= 3
                      ? 'polygon(28% 1.2%, 44% 0.6%, 56% 0.6%, 72% 1.2%, 72% 98.6%, 28% 98.6%)'
                      : 'polygon(24% 2.0%, 39% 0.8%, 61% 0.8%, 76% 2.0%, 76% 98.4%, 24% 98.4%)',
                  background: `radial-gradient(ellipse 65% 58% at 50% 50%, #ffffff 0%, ${activeFx.core} 48%, ${activeFx.accent} 88%, ${activeFx.accent} 100%)`,
                  WebkitMaskImage:
                    'linear-gradient(180deg, transparent 0%, #000 3%, #000 96.5%, transparent 100%)',
                  maskImage:
                    'linear-gradient(180deg, transparent 0%, #000 3%, #000 96.5%, transparent 100%)',
                  willChange: 'opacity',
                }}
              />
            </div>
          )}

          {/* Intact Single Foil Face (Beats 0 & 1 — Zero Seam Gap) */}
          {!isSplitPeel && (
            <div
              className="relative z-10 w-full h-full rounded-b-2xl border-b border-x border-white/15 shadow-2xl flex flex-col items-center justify-between overflow-hidden"
              style={{
                boxShadow: `0 0 ${tapCount * 10 + 14}px ${cfg.glow}`,
              }}
            >
              <PouchFace packType={packType} cfg={cfg} batchCount={batchCount} isBatch={isBatch} />

              {isTopRipped && (
                <div
                  className="absolute top-0 left-0 right-0 h-[2px] z-20 pointer-events-none"
                  style={{
                    background: `linear-gradient(90deg, transparent 4%, ${cfg.accent} 22%, ${cfg.fissureCore} 50%, ${cfg.accent} 78%, transparent 96%)`,
                  }}
                />
              )}
            </div>
          )}

          {/* True Physical 2-Half Foil Split With Friction Struggle, Contract & 3D Curl Detonation */}
          {isSplitPeel && (
            <div className="relative z-10 w-full h-full overflow-visible [perspective:900px]">
              {/* Left Foil Half */}
              <motion.div
                initial={{ x: 0, y: 0, rotate: 0, rotateY: 0, opacity: 1 }}
                animate={
                  isBreach
                    ? { x: -165, y: 12, rotate: -38, rotateY: -34, opacity: 0 }
                    : isContracting
                      ? { x: -1.2, y: 0, rotate: -1.4, rotateY: 0, opacity: 1 }
                      : {
                          x: [0, -1.2, -0.8, -1.4, -4.4, -3.5],
                          y: 0,
                          rotate: [0, -1.2, -0.8, -1.4, -4.5, -3.6],
                          rotateY: 0,
                          opacity: 1,
                        }
                }
                transition={
                  isBreach
                    ? { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
                    : isContracting
                      ? { duration: 0.2, ease: [0.4, 0, 1, 1] }
                      : { duration: 0.36, times: [0, 0.22, 0.36, 0.48, 0.78, 1], ease: 'easeOut' }
                }
                className="absolute inset-0 rounded-b-2xl border-b border-l border-white/20 shadow-2xl flex flex-col items-center justify-between overflow-hidden"
                style={{
                  clipPath: CLIP_LEFT,
                  transformOrigin: '48% 96%',
                  willChange: 'transform, opacity',
                }}
              >
                <PouchFace packType={packType} cfg={cfg} batchCount={batchCount} isBatch={isBatch} />
                <SeamBacklightOverlay coreColor={activeFx.core} accentColor={activeFx.accent} />
              </motion.div>

              {/* Right Foil Half */}
              <motion.div
                initial={{ x: 0, y: 0, rotate: 0, rotateY: 0, opacity: 1 }}
                animate={
                  isBreach
                    ? { x: 165, y: 12, rotate: 38, rotateY: 34, opacity: 0 }
                    : isContracting
                      ? { x: 1.2, y: 0, rotate: 1.4, rotateY: 0, opacity: 1 }
                      : {
                          x: [0, 1.2, 0.8, 1.4, 4.4, 3.5],
                          y: 0,
                          rotate: [0, 1.2, 0.8, 1.4, 4.5, 3.6],
                          rotateY: 0,
                          opacity: 1,
                        }
                }
                transition={
                  isBreach
                    ? { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
                    : isContracting
                      ? { duration: 0.2, ease: [0.4, 0, 1, 1] }
                      : { duration: 0.36, times: [0, 0.22, 0.36, 0.48, 0.78, 1], ease: 'easeOut' }
                }
                className="absolute inset-0 rounded-b-2xl border-b border-r border-white/20 shadow-2xl flex flex-col items-center justify-between overflow-hidden"
                style={{
                  clipPath: CLIP_RIGHT,
                  transformOrigin: '52% 96%',
                  willChange: 'transform, opacity',
                }}
              >
                <PouchFace packType={packType} cfg={cfg} batchCount={batchCount} isBatch={isBatch} />
                <SeamBacklightOverlay coreColor={activeFx.core} accentColor={activeFx.accent} />
              </motion.div>
            </div>
          )}

          {/* Unboxed Volumetric Conic Rays (fades naturally into Spotlight Theater backdrop) */}
          {isSplitPeel && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[380px] h-[380px] sm:w-[440px] sm:h-[440px] z-20 mix-blend-screen overflow-visible"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.5 }}
                animate={
                  isBreach
                    ? { opacity: [1, 0], scale: [1.06, 1.48] }
                    : isContracting
                      ? { opacity: [0.78, 0.95, 0.82, 0.95], scale: [0.92, 1.08, 0.96, 1.12] }
                      : isChargingTension && !shouldReduceMotion
                        ? { opacity: [0.42, 0.58, 0.42], scale: [0.74, 0.86, 0.74] }
                        : isInteractive && !shouldReduceMotion
                          ? { opacity: [0.42, 0.56, 0.42], scale: [0.72, 0.78, 0.72] }
                          : { opacity: [0, 0.22, 0.34, 0.52], scale: [0.5, 0.62, 0.7, 0.78] }
                }
                transition={
                  isBreach
                    ? { duration: 0.24, ease: 'easeOut' }
                    : isContracting
                      ? {
                          duration: isHighHit ? 0.3 : rarityLevel === 'common' ? 0.45 : 0.42,
                          repeat:
                            (isHighHit || isInteractive) && !shouldReduceMotion ? Infinity : 0,
                          repeatType: 'reverse',
                          ease: 'easeInOut',
                        }
                      : isChargingTension && !shouldReduceMotion
                        ? { duration: 0.68, ease: 'easeInOut', repeat: Infinity }
                        : isInteractive && !shouldReduceMotion
                          ? { duration: 1.5, ease: 'easeInOut', repeat: Infinity }
                          : { duration: 0.36, times: [0, 0.22, 0.48, 1], ease: 'easeOut' }
                }
                className="w-full h-full"
                style={{ transformOrigin: '50% 50%', willChange: 'transform, opacity' }}
              >
                <UnboxedConicRays
                  coreColor={activeFx.core}
                  accentColor={activeFx.accent}
                  isContracting={isContracting}
                  isBreach={isBreach}
                  shouldReduceMotion={shouldReduceMotion}
                />
              </motion.div>
            </div>
          )}

          {/* Softly Vertical-Masked Seam Bloom, Vertical Spine & Beat 3 Ignition Flare (no harsh horizontal wall) */}
          {isSplitPeel && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 mix-blend-screen"
              style={{
                WebkitMaskImage:
                  'linear-gradient(180deg, transparent 0%, #000 7%, #000 92%, transparent 100%)',
                maskImage:
                  'linear-gradient(180deg, transparent 0%, #000 7%, #000 92%, transparent 100%)',
              }}
            >
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] h-full sm:w-[400px]">
                <motion.div
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={
                    isBreach
                      ? { opacity: [1, 0], scale: [1.04, 1.38] }
                      : isContracting
                        ? { opacity: [0.84, 1, 0.88, 1], scale: [0.92, 1.04, 0.96, 1.06] }
                        : isChargingTension && !shouldReduceMotion
                          ? { opacity: [0.58, 0.88, 0.58], scale: [0.84, 0.96, 0.84] }
                          : isInteractive && !shouldReduceMotion
                            ? { opacity: [0.46, 0.64, 0.46], scale: [0.82, 0.88, 0.82] }
                            : { opacity: [0, 0.24, 0.36, 0.62], scale: [0.72, 0.78, 0.82, 0.88] }
                  }
                  transition={
                    isBreach
                      ? { duration: 0.24, ease: 'easeOut' }
                      : isContracting
                        ? {
                            duration: isHighHit ? 0.3 : rarityLevel === 'common' ? 0.45 : 0.42,
                            repeat:
                              (isHighHit || isInteractive) && !shouldReduceMotion ? Infinity : 0,
                            repeatType: 'reverse',
                            ease: 'easeInOut',
                          }
                        : isChargingTension && !shouldReduceMotion
                          ? { duration: 0.68, ease: 'easeInOut', repeat: Infinity }
                          : isInteractive && !shouldReduceMotion
                            ? { duration: 1.5, ease: 'easeInOut', repeat: Infinity }
                            : { duration: 0.36, times: [0, 0.22, 0.48, 1], ease: 'easeOut' }
                  }
                  className="w-full h-full"
                  style={{ transformOrigin: '50% 50%', willChange: 'transform, opacity' }}
                >
                  <SeamBloomAndSpine
                    coreColor={activeFx.core}
                    accentColor={activeFx.accent}
                  />
                </motion.div>
              </div>

              {/* Beat 3 180ms White-Hot Seam Ignition Flare (Bridges Beat 2 White -> Rarity Hue) */}
              {isContracting && (
                <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[25] flex items-center justify-center">
                  <motion.div
                    initial={{ opacity: 0.95, scale: 0.6 }}
                    animate={{ opacity: [0.95, 1, 0], scale: [0.6, 1.25, 1.4] }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="w-28 h-60 rounded-full"
                    style={{
                      background: `radial-gradient(ellipse 46% 52% at 50% 50%, #ffffff 0%, ${rarityFx.core} 36%, ${hexToRgba(
                        rarityFx.accent,
                        0.5
                      )} 68%, transparent 100%)`,
                      willChange: 'transform, opacity',
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Unclipped Horizontal Anamorphic Lens Flare & Hot Core (Beat 3 & Breach, Centered Vertically) */}
          {tapCount >= 3 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[340px] h-[340px] sm:w-[400px] sm:h-[400px] z-20 mix-blend-screen overflow-visible"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.88 }}
                animate={
                  isBreach
                    ? { opacity: [1, 0], scale: [1.06, 1.48] }
                    : { opacity: [0.84, 1, 0.88, 1], scale: [0.88, 1.06, 0.94, 1.1] }
                }
                transition={
                  isBreach
                    ? { duration: 0.24, ease: 'easeOut' }
                    : {
                        duration: isHighHit ? 0.3 : rarityLevel === 'common' ? 0.45 : 0.42,
                        repeat:
                          (isHighHit || isInteractive) && !shouldReduceMotion ? Infinity : 0,
                        repeatType: 'reverse',
                        ease: 'easeInOut',
                      }
                }
                className="w-full h-full"
                style={{ transformOrigin: '50% 50%', willChange: 'transform, opacity' }}
              >
                <HorizontalAnamorphicFlare
                  coreColor={activeFx.core}
                  accentColor={activeFx.accent}
                  isContracting={isContracting}
                  isBreach={isBreach}
                  isInteractive={isInteractive}
                  shouldReduceMotion={shouldReduceMotion}
                />
              </motion.div>
            </div>
          )}

          {/* Beat 3 Inward-Collapsing Implosion Ring (Suction Tension Ahead of Breach) */}
          {isContracting && !shouldReduceMotion && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
            >
              <motion.div
                initial={{ opacity: 0, scale: 1.75 }}
                animate={{ opacity: [0, 0.72, 0.88, 0], scale: [1.75, 1.15, 0.42] }}
                transition={{
                  duration: isHighHit ? 0.42 : 0.34,
                  repeat: isInteractive ? Infinity : 0,
                  repeatDelay: isHighHit ? 0.65 : 1.05,
                  ease: [0.4, 0, 0.9, 1],
                }}
                className="w-64 h-64 sm:w-72 sm:h-72 rounded-full border-2"
                style={{
                  borderColor: rarityFx.accent,
                  boxShadow: `inset 0 0 18px ${hexToRgba(rarityFx.core, 0.55)}, 0 0 18px ${hexToRgba(
                    rarityFx.accent,
                    0.55
                  )}`,
                  willChange: 'transform, opacity',
                }}
              />
            </div>
          )}

          {/* Jackpot Sacred-Geometry Arcane Seal Halo Centered on Pouch */}
          {isBreach && isHighHit && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
            >
              <ArcaneSealHalo accentColor={rarityFx.accent} coreColor={rarityFx.core} />
            </div>
          )}

          {/* Instant Frame-0 White-Hot Core Breach Flash (Beat 4, centered on pouch) */}
          {isBreach && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-30"
            >
              <motion.div
                initial={{ opacity: 0.2, scale: 0.55 }}
                animate={{ opacity: [0.2, 1, 0], scale: [0.55, 1.5, 1.9] }}
                transition={{ duration: 0.34, ease: 'easeOut' }}
                className="w-56 h-56 rounded-full"
                style={{
                  background: `radial-gradient(closest-side, #ffffff 0%, ${rarityFx.core} 28%, ${rarityFx.accent} 58%, transparent 100%)`,
                  willChange: 'transform, opacity',
                }}
              />
            </div>
          )}
            </div>
          </motion.div>
        </motion.div>
      </motion.div>
    </div>
  );
}
