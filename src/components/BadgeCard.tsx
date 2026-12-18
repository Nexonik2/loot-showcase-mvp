// src/components/BadgeCard.tsx

import React, { useId, useRef } from 'react';
import type { Badge, BadgeShape } from '@/store/useShowcaseStore';
import { getTierTheme, SHAPE_THEMES } from '@/lib/theme';
import {
  SHAPE_VECTORS,
  PROJECT_ICON_VECTORS,
  getBadgeLabelLayout,
  getTierSvgPalette,
  formatBadgeProjectName,
} from '@/lib/badgeVectors';

export interface BadgeCardProps {
  badge?: Badge;
  tier?: number;
  projectId?: string;
  shape?: BadgeShape;
  count?: number;
  isSelected?: boolean;
  isSlottedOut?: boolean;
  isDisabled?: boolean;
  onClick?: () => void;
  onMouseEnter?: () => void;
}

export const getTierColor = (tier: number) => getTierTheme(tier).active;

export const getMutedTierColor = (tier: number) => getTierTheme(tier).muted;

export default function BadgeCard(props: BadgeCardProps) {
  const {
    badge,
    count,
    isSelected,
    isSlottedOut,
    isDisabled,
    onClick,
    onMouseEnter,
  } = props;

  const rawId = useId();
  const gradId = `badge-grad-${rawId.replace(/:/g, '')}`;

  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef<boolean>(false);

  const tier = badge ? badge.tier : (props.tier ?? 5);
  const projectId = badge ? badge.projectId : props.projectId;
  const resolvedShape: BadgeShape =
    (badge ? badge.shape : props.shape) ??
    (projectId === 'wildcard' ? 'wildcard' : 'hexagon');

  const isWild = projectId === 'wildcard' || resolvedShape === 'wildcard';
  const isMuted = Boolean(isDisabled || isSlottedOut);
  const isInteractive = Boolean(onClick && !isMuted);

  const shapeSpec = SHAPE_VECTORS[resolvedShape] ?? SHAPE_VECTORS.hexagon;
  const palette = getTierSvgPalette(tier);
  const tierTheme = getTierTheme(tier);
  const shapeLabel = SHAPE_THEMES[resolvedShape]?.label ?? resolvedShape;
  const projectDisplay = formatBadgeProjectName(projectId, isWild);
  const labelLayout = getBadgeLabelLayout(isWild ? 'wildcard' : projectId, resolvedShape);

  const customIconPaths =
    PROJECT_ICON_VECTORS[(isWild ? 'wildcard' : projectId || '').toLowerCase()] ?? null;

  const activeStroke = isSelected ? '#34d399' : palette.stroke;
  const activeStrokeWidth = isSelected ? 2.8 : palette.strokeWidth;
  const activeInnerRim = isSelected ? '#6ee7b7' : palette.innerRim;

  const svgFilter = isMuted
    ? undefined
    : isSelected
      ? 'drop-shadow(0 0 10px rgba(52, 211, 153, 0.45))'
      : palette.dropShadow !== 'none'
        ? palette.dropShadow
        : undefined;

  // Zero-scale selection & hover styling prevents neighbor overlap and top-edge pill clipping
  const stateStyle = isDisabled
    ? 'opacity-40 cursor-not-allowed pointer-events-none'
    : isSlottedOut
      ? 'opacity-25 cursor-not-allowed pointer-events-none'
      : isSelected
        ? 'opacity-100'
        : isInteractive
          ? 'cursor-pointer hover:brightness-115 opacity-95 hover:opacity-100'
          : 'opacity-100';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    didDragRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerDownPosRef.current) return;
    const dx = Math.abs(e.clientX - pointerDownPosRef.current.x);
    const dy = Math.abs(e.clientY - pointerDownPosRef.current.y);
    if (dx > 8 || dy > 8) {
      didDragRef.current = true;
    }
  };

  const handleClick = () => {
    if (!isInteractive) return;
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    onClick?.();
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onClick={handleClick}
      onMouseEnter={onMouseEnter}
      title={`${projectDisplay} • ${shapeLabel} • ${tierTheme.label} (T${tier})`}
      className={`ui-keep-dark relative flex items-center justify-center w-full aspect-square transition-all duration-150 select-none ${stateStyle}`}
    >
      {/* Inset Stack Count Pill */}
      {count !== undefined && count > 0 && (
        <div
          className={`absolute -top-1 -right-1 border text-[10px] font-mono font-bold px-1.5 py-0.5 leading-none rounded-full shadow-md z-10 ${
            isDisabled
              ? 'bg-neutral-900 border-neutral-800 text-neutral-400'
              : isSelected
                ? 'bg-emerald-950 border-emerald-400 text-emerald-300'
                : 'bg-neutral-900/95 border-neutral-600 text-neutral-100'
          }`}
        >
          x{count}
        </div>
      )}

      <svg
        viewBox="0 0 100 100"
        className="w-full h-full overflow-visible"
        style={svgFilter ? { filter: svgFilter } : undefined}
        aria-label={`${projectDisplay} ${shapeLabel} ${tierTheme.label}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop
              offset="0%"
              stopColor={palette.gradTop}
              stopOpacity={isMuted ? palette.gradTopOpacity * 0.45 : palette.gradTopOpacity}
            />
            <stop
              offset="100%"
              stopColor={palette.gradBottom}
              stopOpacity={isMuted ? palette.gradBottomOpacity * 0.45 : palette.gradBottomOpacity}
            />
          </linearGradient>
        </defs>

        {/* Selection Outer Contour Halo */}
        {isSelected && !isMuted && (
          <path
            d={shapeSpec.outerPath}
            fill="none"
            stroke="#34d399"
            strokeWidth={4.5}
            strokeOpacity={0.35}
            strokeLinejoin="round"
          />
        )}

        {/* Layer 1: 100% Opaque Silhouette Base Plate (masks Showcase conduit lines cleanly) */}
        <path d={shapeSpec.outerPath} fill="#09090b" />

        {/* Layer 2: Tier Surface Wash, Outer Stroke & Inner Bevel Rim */}
        <path
          d={shapeSpec.outerPath}
          fill={`url(#${gradId})`}
          stroke={activeStroke}
          strokeWidth={activeStrokeWidth}
          strokeOpacity={isMuted ? 0.45 : 1}
          strokeLinejoin="round"
        />
        <path
          d={shapeSpec.innerRimPath}
          fill="none"
          stroke={activeInnerRim}
          strokeWidth={1}
          strokeOpacity={isMuted ? 0.16 : palette.innerRimOpacity}
          strokeLinejoin="round"
        />

        {/* Layer 3: Custom SVG Project Crest OR Bold White Project Text Label */}
        {customIconPaths ? (
          <g
            transform={`translate(${shapeSpec.crestCenter.x}, ${shapeSpec.crestCenter.y}) scale(${shapeSpec.crestScale}) translate(-50, -50)`}
            color="#ffffff"
            opacity={isMuted ? 0.52 : 0.96}
          >
            {customIconPaths.map((layer, idx) => (
              <path
                key={idx}
                d={layer.d}
                fill={layer.fill ?? 'none'}
                fillOpacity={layer.fillOpacity}
                fillRule={layer.fillRule}
                stroke={layer.stroke ?? 'none'}
                strokeWidth={layer.strokeWidth ?? 1.8}
                strokeOpacity={layer.strokeOpacity}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>
        ) : (
          <text
            x={shapeSpec.labelCenter.x}
            y={shapeSpec.labelCenter.y}
            textAnchor="middle"
            dominantBaseline="central"
            fill="#ffffff"
            fillOpacity={isMuted ? 0.55 : 1}
            fontSize={labelLayout.fontSize}
            fontWeight={800}
            letterSpacing="0.03em"
            paintOrder="stroke fill"
            stroke="#09090b"
            strokeWidth={2.4}
            strokeLinejoin="round"
          >
            {labelLayout.lines.length === 1 ? (
              labelLayout.lines[0]
            ) : (
              <>
                <tspan x={shapeSpec.labelCenter.x} dy="-0.58em">
                  {labelLayout.lines[0]}
                </tspan>
                <tspan x={shapeSpec.labelCenter.x} dy="1.16em">
                  {labelLayout.lines[1]}
                </tspan>
              </>
            )}
          </text>
        )}
      </svg>
    </div>
  );
}
