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
  const cleanId = rawId.replace(/:/g, '');
  const clipId = `badge-clip-${cleanId}`;
  const innerClipId = `badge-inner-clip-${cleanId}`;
  const bezelGradId = `badge-bezel-${cleanId}`;
  const innerWallGradId = `badge-inner-wall-${cleanId}`;
  const plateGradId = `badge-plate-${cleanId}`;
  const sheenGradId = `badge-sheen-${cleanId}`;
  const crestGradId = `badge-crest-${cleanId}`;
  const innerShadowMaskId = `badge-inner-shadow-${cleanId}`;
  const hoverSheenGradId = `badge-hover-${cleanId}`;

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

  const activeStrokeWidth = isSelected ? 2.8 : palette.strokeWidth;
  const activeInnerRim = isSelected ? '#6ee7b7' : palette.innerRim;

  const bezelLight = isSelected ? '#a7f3d0' : palette.bezelLight;
  const bezelMid = isSelected ? '#34d399' : palette.bezelMid;
  const bezelDark = isSelected ? '#059669' : palette.bezelDark;

  const useWildcardPearl = isWild && tier > 1;
  const crestTop = useWildcardPearl ? '#fffbeb' : palette.crestTop;
  const crestMid = useWildcardPearl ? '#fde68a' : palette.crestMid;
  const crestBottom = useWildcardPearl ? '#b48a3e' : palette.crestBottom;
  const effectiveEtchingOpacity = isWild && palette.etchingOpacity === 0 ? 0.1 : palette.etchingOpacity;

  const tickAngles = [0, 45, 90, 135, 180, 225, 270, 315];
  const sunburstAngles = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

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
      className={`group ui-keep-dark relative flex items-center justify-center w-full aspect-square transition-all duration-150 select-none ${stateStyle}`}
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
          <clipPath id={clipId}>
            <path d={shapeSpec.outerPath} />
          </clipPath>

          <clipPath id={innerClipId}>
            <path d={shapeSpec.innerRimPath} />
          </clipPath>

          <linearGradient
            id={bezelGradId}
            gradientUnits="userSpaceOnUse"
            x1="12"
            y1="6"
            x2="88"
            y2="94"
          >
            <stop offset="0%" stopColor={bezelLight} />
            <stop offset="48%" stopColor={bezelMid} />
            <stop offset="100%" stopColor={bezelDark} />
          </linearGradient>

          <linearGradient
            id={innerWallGradId}
            gradientUnits="userSpaceOnUse"
            x1="15"
            y1="12"
            x2="85"
            y2="88"
          >
            <stop offset="0%" stopColor="#000000" stopOpacity="0.85" />
            <stop offset="45%" stopColor={bezelDark} stopOpacity="0.55" />
            <stop offset="100%" stopColor={bezelLight} stopOpacity="0.85" />
          </linearGradient>

          <radialGradient id={plateGradId} cx="38%" cy="30%" r="72%">
            <stop
              offset="0%"
              stopColor={palette.plateCenter}
              stopOpacity={isMuted ? 0.72 : 1}
            />
            <stop offset="82%" stopColor={palette.plateEdge} />
            <stop offset="100%" stopColor="#050507" />
          </radialGradient>

          <linearGradient id={sheenGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.15" />
            <stop offset="46%" stopColor="#ffffff" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>

          <linearGradient
            id={crestGradId}
            gradientUnits="userSpaceOnUse"
            x1="28"
            y1="26"
            x2="72"
            y2="74"
          >
            <stop offset="0%" stopColor={crestBottom} />
            <stop offset="50%" stopColor={crestMid} />
            <stop offset="100%" stopColor={crestTop} />
          </linearGradient>

          {customIconPaths && (
            <mask
              id={innerShadowMaskId}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="100"
              height="100"
            >
              {customIconPaths.map((layer, idx) => {
                const isWash = layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
                const hasSolidFill = !isWash && layer.fill === 'currentColor';
                const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
                if (!hasSolidFill && !hasStroke) return null;
                return (
                  <path
                    key={`mask-base-${idx}`}
                    d={layer.d}
                    fill={hasSolidFill ? '#ffffff' : 'none'}
                    fillRule={layer.fillRule}
                    stroke={hasStroke ? '#ffffff' : 'none'}
                    strokeWidth={hasStroke ? (layer.strokeWidth ?? 1.8) : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
              <g transform="translate(1.25, 1.45)">
                {customIconPaths.map((layer, idx) => {
                  const isWash = layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
                  const hasSolidFill = !isWash && layer.fill === 'currentColor';
                  const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
                  if (!hasSolidFill || hasStroke) return null;
                  return (
                    <path
                      key={`mask-cut-fill-${idx}`}
                      d={layer.d}
                      fill="#000000"
                      fillRule={layer.fillRule}
                      stroke="none"
                    />
                  );
                })}
              </g>
              <g transform="translate(0.75, 0.9)">
                {customIconPaths.map((layer, idx) => {
                  const isWash = layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
                  const hasSolidFill = !isWash && layer.fill === 'currentColor';
                  const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
                  if (!hasStroke) return null;
                  return (
                    <path
                      key={`mask-cut-stroke-${idx}`}
                      d={layer.d}
                      fill={hasSolidFill ? '#000000' : 'none'}
                      fillRule={layer.fillRule}
                      stroke="#000000"
                      strokeWidth={layer.strokeWidth ?? 1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            </mask>
          )}

          <linearGradient id={hoverSheenGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Layer 1: Selection Outer Contour Halo */}
        {isSelected && !isMuted && (
          <path
            d={shapeSpec.outerPath}
            fill="none"
            stroke="#34d399"
            strokeWidth={4.8}
            strokeOpacity={0.35}
            strokeLinejoin="round"
          />
        )}

        {/* Layer 2: Opaque Silhouette Base Plate + Concave Enamel Surface + Top-Left Sheen */}
        <path d={shapeSpec.outerPath} fill="#050507" />
        <path d={shapeSpec.outerPath} fill={`url(#${plateGradId})`} />

        <g clipPath={`url(#${clipId})`}>
          <path
            d={shapeSpec.outerPath}
            fill={`url(#${sheenGradId})`}
            opacity={isMuted ? 0.3 : 1}
          />

          {/* Layer 3: Tier-Scaled Recessed Etching / Filigree */}
          <g transform={`translate(${shapeSpec.crestCenter.x}, ${shapeSpec.crestCenter.y})`}>
            {(tier <= 2 || isWild) && (
              <>
                <circle
                  cx="0"
                  cy="0"
                  r="22"
                  fill={palette.bezelMid}
                  fillOpacity={tier === 1 ? 0.16 : 0.1}
                />
                {sunburstAngles.map((deg) => (
                  <line
                    key={`sun-${deg}`}
                    x1="0"
                    y1="-14"
                    x2="0"
                    y2="-38"
                    stroke={activeInnerRim}
                    strokeWidth="0.55"
                    strokeOpacity={effectiveEtchingOpacity}
                    transform={`rotate(${deg})`}
                  />
                ))}
              </>
            )}

            {(tier <= 3 || isWild) && (
              <>
                {tickAngles.map((deg) => (
                  <line
                    key={`tick-${deg}`}
                    x1="0"
                    y1="-24.5"
                    x2="0"
                    y2="-28"
                    stroke={activeInnerRim}
                    strokeWidth="0.7"
                    strokeOpacity={effectiveEtchingOpacity * 1.6}
                    transform={`rotate(${deg})`}
                  />
                ))}
                <circle
                  cx="0"
                  cy="0"
                  r="24.5"
                  fill="none"
                  stroke={activeInnerRim}
                  strokeWidth="0.65"
                  strokeOpacity={effectiveEtchingOpacity * 1.4}
                />
              </>
            )}
          </g>
        </g>

        {/* Layer 4: Sculpted 3-Layer Chamfered Metallic Bezel & Sunken Inner Well Seam */}
        <path
          d={shapeSpec.outerPath}
          fill="none"
          stroke="#050507"
          strokeWidth={activeStrokeWidth + 1.8}
          strokeLinejoin="round"
        />
        <path
          d={shapeSpec.outerPath}
          fill="none"
          stroke={`url(#${bezelGradId})`}
          strokeWidth={activeStrokeWidth + 0.5}
          strokeOpacity={isMuted ? 0.45 : 1}
          strokeLinejoin="round"
        />
        <g clipPath={`url(#${innerClipId})`} className="pointer-events-none">
          <path
            d={shapeSpec.innerRimPath}
            transform="translate(1.1, 1.3)"
            fill="none"
            stroke="#000000"
            strokeWidth="2.8"
            strokeOpacity={isMuted ? 0.25 : 0.72}
            strokeLinejoin="round"
          />
          <path
            d={shapeSpec.innerRimPath}
            transform="translate(-0.7, -0.8)"
            fill="none"
            stroke={bezelLight}
            strokeWidth="1.0"
            strokeOpacity={isMuted ? 0.08 : 0.22}
            strokeLinejoin="round"
          />
        </g>
        <path
          d={shapeSpec.innerRimPath}
          fill="none"
          stroke={`url(#${innerWallGradId})`}
          strokeWidth="1.25"
          strokeOpacity={isMuted ? 0.3 : 1}
          strokeLinejoin="round"
        />

        {/* Layer 5: Pure-Vector Recessed ("Intruded") Die-Struck Crest OR Bold Text Label */}
        {customIconPaths ? (
          <g
            transform={`translate(${shapeSpec.crestCenter.x}, ${shapeSpec.crestCenter.y}) scale(${shapeSpec.crestScale}) translate(-50, -50)`}
            opacity={isMuted ? 0.5 : 1}
          >
            {/* Pass 1: Top-Left Layer-2 Drop-Off Wall */}
            <g transform="translate(-0.75, -0.9)" opacity="0.92">
              {customIconPaths.map((layer, idx) => {
                const isWash = layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
                const hasSolidFill = !isWash && layer.fill === 'currentColor';
                const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
                if (!hasSolidFill && !hasStroke) return null;
                return (
                  <path
                    key={`recess-wall-${idx}`}
                    d={layer.d}
                    fill={hasSolidFill ? '#000000' : 'none'}
                    fillRule={layer.fillRule}
                    stroke={hasStroke ? '#000000' : 'none'}
                    strokeWidth={hasStroke ? (layer.strokeWidth ?? 1.8) + 0.55 : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>

            {/* Pass 2: Bottom-Right Exposed Layer-2 Rim Catch-Light */}
            <g transform="translate(0.65, 0.8)" opacity="0.68">
              {customIconPaths.map((layer, idx) => {
                const isWash = layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
                const hasSolidFill = !isWash && layer.fill === 'currentColor';
                const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
                if (!hasSolidFill && !hasStroke) return null;
                return (
                  <path
                    key={`recess-rim-${idx}`}
                    d={layer.d}
                    fill={hasSolidFill ? bezelLight : 'none'}
                    fillRule={layer.fillRule}
                    stroke={hasStroke ? bezelLight : 'none'}
                    strokeWidth={hasStroke ? (layer.strokeWidth ?? 1.8) : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>

            {/* Pass 3: Recessed Pocket Washes */}
            {customIconPaths.map((layer, idx) =>
              layer.fill === 'currentColor' &&
              layer.fillOpacity !== undefined &&
              layer.fillOpacity < 0.5 ? (
                <React.Fragment key={`wash-${idx}`}>
                  <path
                    d={layer.d}
                    fill="#000000"
                    fillOpacity={layer.fillOpacity * 0.45}
                    fillRule={layer.fillRule}
                    stroke="none"
                  />
                  <path
                    d={layer.d}
                    fill={activeInnerRim}
                    fillOpacity={layer.fillOpacity * 0.55}
                    fillRule={layer.fillRule}
                    stroke="none"
                  />
                </React.Fragment>
              ) : null
            )}

            {/* Pass 4: Recessed Icon Metallic Floor */}
            {customIconPaths.map((layer, idx) => {
              const suppressWashFill =
                layer.fillOpacity !== undefined && layer.fillOpacity < 0.5;
              const hasSolidFill = !suppressWashFill && layer.fill === 'currentColor';
              const hasStroke = Boolean(layer.stroke && layer.stroke !== 'none');
              return (
                <path
                  key={`body-${idx}`}
                  d={layer.d}
                  fill={hasSolidFill ? `url(#${crestGradId})` : 'none'}
                  fillOpacity={suppressWashFill ? undefined : layer.fillOpacity}
                  fillRule={layer.fillRule}
                  stroke={hasStroke ? `url(#${crestGradId})` : 'none'}
                  strokeWidth={layer.strokeWidth ?? 1.8}
                  strokeOpacity={layer.strokeOpacity}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Pass 5: Masked Inner Overhang Shadow */}
            <rect
              x="0"
              y="0"
              width="100"
              height="100"
              fill="#000000"
              fillOpacity="0.58"
              mask={`url(#${innerShadowMaskId})`}
              className="pointer-events-none"
            />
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

        {/* Layer 6: Clipped GPU Hover Specular Sheen */}
        {!isMuted && (
          <g clipPath={`url(#${clipId})`} className="pointer-events-none">
            <rect
              className="badge-hover-sheen"
              x="-60"
              y="-10"
              width="44"
              height="120"
              fill={`url(#${hoverSheenGradId})`}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
