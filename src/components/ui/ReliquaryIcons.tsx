import React from 'react';
import { PROJECT_ICON_VECTORS } from '@/lib/badgeVectors';

export interface ReliquaryIconProps {
  size?: number;
  className?: string;
}

/**
 * Vertical foil booster pack silhouette with serrated crimps and faceted seal.
 */
export function SealedPackIcon({ size = 16, className = '' }: ReliquaryIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M5 6.5h14" />
      <path d="M5 17.5h14" />
      <path d="M12 9.2L14.6 12L12 14.8L9.4 12Z" />
    </svg>
  );
}

/**
 * Unsealed booster pouch with lifted top tear tab and radiant light rays.
 */
export function OpenPackIcon({ size = 16, className = '' }: ReliquaryIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M5 9.5L19 7v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9.5Z" />
      <path d="M5 9.5l3.5-3.2 10.5-1.6" />
      <path d="M5 18.5h14" />
      <path d="M12 2.5v2.8" />
      <path d="M8.5 3.6l1.1 2.2" />
      <path d="M15.5 3.2l-1.1 2.2" />
    </svg>
  );
}

/**
 * Engraved Loot reliquary emblem (nested faceted diamond with center pip).
 */
export function BrandRelicIcon({ size = 18, className = '' }: ReliquaryIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2.5L21.5 12L12 21.5L2.5 12Z" />
      <path d="M12 6.8L17.2 12L12 17.2L6.8 12Z" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Compact project crest helper for filter chips and bias selectors.
 */
export function ProjectCrestIcon({
  projectId,
  size = 14,
  className = '',
}: ReliquaryIconProps & { projectId: string }) {
  const layers = PROJECT_ICON_VECTORS[projectId.trim().toLowerCase()];
  if (!layers) return null;

  return (
    <svg
      width={size}
      height={size}
      viewBox="24 24 52 52"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {layers.map((layer, idx) => (
        <path
          key={idx}
          d={layer.d}
          fill={layer.fill ?? 'none'}
          fillOpacity={layer.fillOpacity}
          fillRule={layer.fillRule}
          stroke={layer.stroke ?? 'none'}
          strokeWidth={layer.strokeWidth ? layer.strokeWidth * 1.15 : 2}
          strokeOpacity={layer.strokeOpacity}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
