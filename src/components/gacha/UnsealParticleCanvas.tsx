// src/components/gacha/UnsealParticleCanvas.tsx

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { PackType } from '@/store/useShowcaseStore';
import { RARITY_FX_PALETTES, type RevealRarityLevel } from './gachaRarity';

type ParticleKind = 'foil' | 'needle' | 'glyph' | 'mote';
type GlyphShape = 'circle' | 'square' | 'triangle' | 'hexagon' | 'star';

interface Particle {
  kind: ParticleKind;
  glyph: GlyphShape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseSize: number;
  angle: number;
  spin: number;
  tumble: number;
  tumbleSpeed: number;
  progress: number;
  alpha: number;
  decay: number;
  spawnDelayMs: number;
  color: string;
}

interface UnsealParticleCanvasProps {
  packType: PackType;
  rarityLevel?: RevealRarityLevel;
  mode?: 'breach' | 'cardPop' | 'chargeSparks';
  originX?: number;
  originY?: number;
  durationMs?: number;
  revealDelayMs?: number;
  particleCount?: number;
  onRevealStart?: () => void;
  onComplete?: () => void;
}

const PACK_TO_DEFAULT_RARITY: Record<PackType, RevealRarityLevel> = {
  explorer: 'uncommon',
  adventurer: 'rare',
  degen: 'epic',
};

const PACK_FOIL_COLORS: Record<PackType, string[]> = {
  explorer: ['#059669', '#10b981', '#34d399', '#e2e8f0'],
  adventurer: ['#2563eb', '#3b82f6', '#60a5fa', '#e2e8f0'],
  degen: ['#7e22ce', '#a855f7', '#d946ef', '#f3e8ff'],
};

const GLYPH_SHAPES: readonly GlyphShape[] = ['circle', 'square', 'triangle', 'hexagon', 'star'];

function drawHollowGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: GlyphShape,
  r: number
) {
  ctx.beginPath();
  if (glyph === 'circle') {
    ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
  } else if (glyph === 'square') {
    const half = r * 0.78;
    ctx.rect(-half, -half, half * 2, half * 2);
  } else if (glyph === 'triangle') {
    // Downward heraldic triangle
    ctx.moveTo(-r * 0.88, -r * 0.65);
    ctx.lineTo(r * 0.88, -r * 0.65);
    ctx.lineTo(0, r * 0.95);
    ctx.closePath();
  } else if (glyph === 'hexagon') {
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 2;
      const px = Math.cos(a) * r * 0.92;
      const py = Math.sin(a) * r * 0.92;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else {
    // 4-point star outline
    const rOut = r * 1.1;
    const rIn = r * 0.36;
    ctx.moveTo(0, -rOut);
    ctx.lineTo(rIn, -rIn);
    ctx.lineTo(rOut, 0);
    ctx.lineTo(rIn, rIn);
    ctx.lineTo(0, rOut);
    ctx.lineTo(-rIn, rIn);
    ctx.lineTo(-rOut, 0);
    ctx.lineTo(-rIn, -rIn);
    ctx.closePath();
  }
  ctx.stroke();
}

export default function UnsealParticleCanvas({
  packType,
  rarityLevel,
  mode = 'breach',
  originX,
  originY,
  durationMs,
  revealDelayMs = 360,
  particleCount,
  onRevealStart,
  onComplete,
}: UnsealParticleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onRevealStartRef = useRef(onRevealStart);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onRevealStartRef.current = onRevealStart;
    onCompleteRef.current = onComplete;
  }, [onRevealStart, onComplete]);

  useEffect(() => {
    const isChargeSparks = mode === 'chargeSparks';
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      if (!isChargeSparks) {
        onRevealStartRef.current?.();
        onCompleteRef.current?.();
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isNarrow = window.innerWidth < 768;
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = isNarrow ? Math.min(rawDpr, 1.5) : Math.min(rawDpr, 2);

    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.scale(dpr, dpr);

    const isCardPop = mode === 'cardPop';
    const effectiveRarity = rarityLevel ?? PACK_TO_DEFAULT_RARITY[packType];
    const fxPalette = RARITY_FX_PALETTES[effectiveRarity];
    const centerX = originX ?? width / 2;
    const centerY = originY ?? height / 2;
    const palette = fxPalette.particles;

    if (isChargeSparks) {
      interface ChargeSpark {
        direction: 'outward' | 'inward';
        kind: 'needle' | 'diamond';
        x: number;
        y: number;
        targetX: number;
        targetY: number;
        vx: number;
        vy: number;
        size: number;
        age: number;
        maxLife: number;
        color: string;
      }

      const maxSparks = isNarrow ? 22 : 34;
      const isHighHit = effectiveRarity === 'epic' || effectiveRarity === 'wildcard';
      const spawnIntervalSec = isHighHit ? 0.028 : 0.042;
      const sparks: ChargeSpark[] = [];
      let spawnAccumulator = 0;
      let animationFrameId: number;
      let lastTime = performance.now();

      const spawnSpark = () => {
        if (sparks.length >= maxSparks) return;

        if (Math.random() < 0.35) {
          // Inward-drawn wisp converging directly into the clamped fissure seam
          const outerAngle = Math.random() * Math.PI * 2;
          const dist = 95 + Math.random() * 50;
          const startX = centerX + Math.cos(outerAngle) * dist;
          const startY = centerY + Math.sin(outerAngle) * dist;
          const targetX = centerX + (Math.random() - 0.5) * 10;
          const targetY = centerY + (Math.random() - 0.5) * 90;
          const dx = targetX - startX;
          const dy = targetY - startY;
          const norm = Math.hypot(dx, dy) || 1;
          const speed = isHighHit ? 220 + Math.random() * 120 : 175 + Math.random() * 105;

          sparks.push({
            direction: 'inward',
            kind: 'needle',
            x: startX,
            y: startY,
            targetX,
            targetY,
            vx: (dx / norm) * speed,
            vy: (dy / norm) * speed,
            size: isHighHit ? 2.0 + Math.random() * 1.4 : 1.6 + Math.random() * 1.2,
            age: 0,
            maxLife: 0.38 + Math.random() * 0.18,
            color:
              Math.random() < 0.25
                ? '#ffffff'
                : palette[Math.floor(Math.random() * palette.length)],
          });
          return;
        }

        const offsetX = (Math.random() - 0.5) * 14;
        const offsetY = (Math.random() - 0.5) * 120;
        // Outward trajectories escaping the vertical fissure seam
        const side = offsetX >= 0 ? 1 : -1;
        const spreadAngle = (Math.random() - 0.5) * 2.2;
        const angle = side > 0 ? spreadAngle : Math.PI + spreadAngle;
        const speed = isHighHit ? 140 + Math.random() * 120 : 90 + Math.random() * 125;

        sparks.push({
          direction: 'outward',
          kind: Math.random() < 0.62 ? 'needle' : 'diamond',
          x: centerX + offsetX,
          y: centerY + offsetY,
          targetX: centerX,
          targetY: centerY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: isHighHit ? 2.2 + Math.random() * 1.8 : 1.7 + Math.random() * 1.5,
          age: 0,
          maxLife: 0.42 + Math.random() * 0.3,
          color:
            Math.random() < 0.32
              ? '#ffffff'
              : palette[Math.floor(Math.random() * palette.length)],
        });
      };

      // Seed an immediate small cluster on Beat 3 entry
      for (let i = 0; i < (isHighHit ? 10 : 6); i++) {
        spawnSpark();
      }

      const renderChargeSparks = (now: number) => {
        const dtSec = Math.min(Math.max((now - lastTime) / 1000, 0.004), 0.05);
        lastTime = now;

        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        spawnAccumulator += dtSec;
        while (spawnAccumulator >= spawnIntervalSec) {
          spawnAccumulator -= spawnIntervalSec;
          spawnSpark();
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.age += dtSec;
          if (s.age >= s.maxLife) {
            sparks.splice(i, 1);
            continue;
          }

          if (s.direction === 'inward') {
            const accel = Math.pow(1.6, dtSec);
            s.x += s.vx * dtSec;
            s.y += s.vy * dtSec;
            s.vx *= accel;
            s.vy *= accel;

            if (Math.hypot(s.targetX - s.x, s.targetY - s.y) <= 10) {
              sparks.splice(i, 1);
              continue;
            }
          } else {
            const drag = Math.pow(0.24, dtSec);
            s.x += s.vx * dtSec;
            s.y += s.vy * dtSec;
            s.vx *= drag;
            s.vy *= drag;
          }

          const lifeT = s.age / s.maxLife;
          const alpha = lifeT < 0.15 ? lifeT / 0.15 : 1 - (lifeT - 0.15) / 0.85;

          if (s.direction === 'inward') {
            // Elongated luminous streak with white-hot leading tip converging into the fissure
            const dir = Math.atan2(s.vy, s.vx);
            const speedMag = Math.hypot(s.vx, s.vy);
            const len = Math.max(12, Math.min(30, speedMag * 0.095));

            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.rotate(dir);

            ctx.fillStyle = s.color;
            ctx.globalAlpha = alpha * 0.88;
            ctx.beginPath();
            ctx.moveTo(len * 0.65, 0);
            ctx.lineTo(-len * 0.5, -s.size * 0.5);
            ctx.lineTo(-len * 0.28, 0);
            ctx.lineTo(-len * 0.5, s.size * 0.5);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = alpha * 0.95;
            ctx.beginPath();
            ctx.arc(len * 0.42, 0, Math.max(0.9, s.size * 0.42), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (s.kind === 'needle') {
            const dir = Math.atan2(s.vy, s.vx);
            const speedMag = Math.hypot(s.vx, s.vy);
            const len = Math.max(6, Math.min(20, speedMag * 0.075));

            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.rotate(dir);
            ctx.fillStyle = s.color;
            ctx.globalAlpha = alpha * 0.92;
            ctx.beginPath();
            ctx.moveTo(len * 0.6, 0);
            ctx.lineTo(-len * 0.4, -s.size * 0.45);
            ctx.lineTo(-len * 0.2, 0);
            ctx.lineTo(-len * 0.4, s.size * 0.45);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          } else {
            const r = s.size * (1 - lifeT * 0.25);
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.fillStyle = s.color;
            ctx.globalAlpha = alpha * 0.72;
            ctx.beginPath();
            ctx.moveTo(0, -r * 1.4);
            ctx.lineTo(r * 0.9, 0);
            ctx.lineTo(0, r * 1.4);
            ctx.lineTo(-r * 0.9, 0);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.globalAlpha = alpha * 0.95;
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(0.8, r * 0.38), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        ctx.restore();
        animationFrameId = requestAnimationFrame(renderChargeSparks);
      };

      animationFrameId = requestAnimationFrame(renderChargeSparks);
      return () => {
        cancelAnimationFrame(animationFrameId);
      };
    }

    const effectiveDurationMs = durationMs ?? (isCardPop ? 920 : 3200);
    const foilPalette = PACK_FOIL_COLORS[packType];
    const shockColor = fxPalette.shockwave;
    const totalCount =
      particleCount ??
      (isCardPop
        ? isNarrow
          ? 36
          : 52
        : isNarrow
          ? fxPalette.mobileCount
          : fxPalette.desktopCount);
    const speedScale = isCardPop ? 0.68 : isNarrow ? 0.85 : 1.05;

    const particles: Particle[] = Array.from({ length: totalCount }, (_, i) => {
      const roll = i / totalCount;
      const kind: ParticleKind = isCardPop
        ? roll < 0.45
          ? 'needle'
          : 'glyph'
        : roll < 0.26
          ? 'foil'
          : roll < 0.5
            ? 'needle'
            : roll < 0.72
              ? 'glyph'
              : 'mote';

      const angle = Math.random() * Math.PI * 2;
      const baseSpeed =
        kind === 'needle'
          ? 6.4 + Math.random() * 8.2
          : kind === 'foil'
            ? 3.8 + Math.random() * 5.8
            : kind === 'glyph'
              ? 3.0 + Math.random() * 5.2
              : 1.4 + Math.random() * 3.0;
      const speed = baseSpeed * speedScale;
      const isAftershock = !isCardPop && i >= Math.floor(totalCount * 0.75);

      return {
        kind,
        glyph: GLYPH_SHAPES[i % GLYPH_SHAPES.length],
        x: centerX + (Math.random() - 0.5) * 16,
        y: centerY + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'mote' ? 0.8 : 1.5),
        baseSize:
          kind === 'needle'
            ? 2.0 + Math.random() * 1.8
            : kind === 'foil'
              ? 3.5 + Math.random() * 3.2
              : kind === 'glyph'
                ? 3.6 + Math.random() * 3.0
                : 1.8 + Math.random() * 1.6,
        angle,
        spin: (Math.random() - 0.5) * 0.16,
        tumble: Math.random() * Math.PI * 2,
        tumbleSpeed: (Math.random() - 0.5) * 0.34,
        progress: 0,
        alpha: kind === 'mote' ? 0.9 : 1,
        decay:
          kind === 'needle'
            ? 0.022 + Math.random() * 0.012
            : kind === 'foil'
              ? 0.013 + Math.random() * 0.008
              : kind === 'glyph'
                ? 0.0065 + Math.random() * 0.0045
                : 0.0034 + Math.random() * 0.0022,
        spawnDelayMs: isAftershock ? 80 + Math.random() * 180 : 0,
        color:
          kind === 'foil'
            ? foilPalette[Math.floor(Math.random() * foilPalette.length)]
            : palette[Math.floor(Math.random() * palette.length)],
      };
    });

    let animationFrameId: number;
    let hasTriggeredReveal = false;
    const startTime = performance.now();
    let lastTime = startTime;

    const render = (now: number) => {
      const elapsed = now - startTime;
      const dt = Math.min(Math.max((now - lastTime) / 16.667, 0.25), 2.5);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      if (!isCardPop && !hasTriggeredReveal && elapsed >= revealDelayMs) {
        hasTriggeredReveal = true;
        onRevealStartRef.current?.();
      }

      // 1. Expanding Crisp Shockwave Rings (Zero shadowBlur)
      const ringDur = isCardPop ? 240 : 320;
      if (elapsed <= ringDur) {
        const ringT = elapsed / ringDur;
        const easeOut = 1 - Math.pow(1 - ringT, 3);
        const maxRadius = isCardPop ? 90 : isNarrow ? 155 : 220;
        const radius = 14 + easeOut * maxRadius;
        const ringAlpha = Math.max(0, (1 - ringT) * 0.76);

        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = ringAlpha * 0.78;
        ctx.lineWidth = Math.max(1, (isCardPop ? 2.2 : 3.2) * (1 - ringT));
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = shockColor;
        ctx.globalAlpha = ringAlpha * 0.48;
        ctx.lineWidth = Math.max(2, (isCardPop ? 5 : 8) * (1 - ringT));
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius * 0.92, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (!isCardPop && fxPalette.doubleShockwave && elapsed >= 80 && elapsed <= 420) {
        const ringT2 = (elapsed - 80) / 340;
        const easeOut2 = 1 - Math.pow(1 - ringT2, 3);
        const maxRadius2 = isNarrow ? 190 : 270;
        const radius2 = 18 + easeOut2 * maxRadius2;
        const ringAlpha2 = Math.max(0, (1 - ringT2) * 0.58);

        ctx.save();
        ctx.strokeStyle = shockColor;
        ctx.globalAlpha = ringAlpha2;
        ctx.lineWidth = Math.max(1.2, 4.5 * (1 - ringT2));
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Thematic Two-Stage Particles (Metallic Foil Slivers, Light Needles, Badge Glyphs, Lingering Dust Motes)
      let aliveCount = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.alpha <= 0) continue;
        if (elapsed < p.spawnDelayMs) {
          aliveCount++;
          continue;
        }

        if (p.kind === 'mote') {
          const moteDrag = Math.pow(0.935, dt);
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= moteDrag;
          p.vy *= moteDrag;
          p.vy -= 0.012 * dt; // Gentle weightless upward float behind revealed badges
        } else {
          const drag = Math.pow(
            p.kind === 'needle' ? 0.962 : p.kind === 'foil' ? 0.965 : 0.968,
            dt
          );
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += (p.kind === 'foil' ? 0.09 : p.kind === 'glyph' ? 0.025 : 0.055) * dt;
          p.vx *= drag;
          p.vy *= p.kind === 'glyph' ? drag : Math.pow(0.988, dt);
        }

        p.angle += p.spin * dt;
        p.tumble += p.tumbleSpeed * dt;

        const stepDecay = p.decay * dt;
        p.progress = Math.min(1, p.progress + stepDecay);
        p.alpha = Math.max(0, p.alpha - stepDecay);

        if (p.kind === 'needle') {
          const dirAngle = Math.atan2(p.vy, p.vx);
          const speedMag = Math.hypot(p.vx, p.vy);
          const streakLen = Math.max(8, Math.min(34, speedMag * 3.1));

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(dirAngle);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = p.alpha;
          ctx.beginPath();
          ctx.moveTo(streakLen * 0.55, 0);
          ctx.lineTo(-streakLen * 0.45, -p.baseSize * 0.48);
          ctx.lineTo(-streakLen * 0.25, 0);
          ctx.lineTo(-streakLen * 0.45, p.baseSize * 0.48);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'foil') {
          // Tumbling metallic pack wrapper confetti sliver
          const flipWidth = Math.max(0.2, Math.abs(Math.cos(p.tumble))) * p.baseSize * 1.15;
          const sliverH = p.baseSize * 1.65;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = p.alpha * 0.92;
          ctx.fillRect(-flipWidth * 0.5, -sliverH * 0.5, flipWidth, sliverH);
          ctx.restore();
        } else if (p.kind === 'glyph') {
          // Crisp hollow geometric badge-shape outline
          const s = p.baseSize * (1 + p.progress * 0.35);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = p.alpha * 0.9;
          drawHollowGlyph(ctx, p.glyph, s);
          ctx.restore();
        } else {
          // Soft twinkling upward dust mote behind revealed cards
          const twinkle = 0.6 + 0.4 * Math.sin(elapsed * 0.008 + i);
          ctx.save();
          ctx.fillStyle = p.color;
          ctx.globalAlpha = p.alpha * 0.28 * twinkle;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.baseSize * 2.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = p.alpha * 0.85 * twinkle;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.baseSize * 0.72, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        aliveCount++;
      }

      if (aliveCount > 0 && elapsed < effectiveDurationMs) {
        animationFrameId = requestAnimationFrame(render);
      } else {
        if (!isCardPop && !hasTriggeredReveal) {
          hasTriggeredReveal = true;
          onRevealStartRef.current?.();
        }
        ctx.clearRect(0, 0, width, height);
        onCompleteRef.current?.();
      }
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [packType, rarityLevel, mode, originX, originY, durationMs, revealDelayMs, particleCount]);

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-screen h-screen pointer-events-none z-[60] mix-blend-screen"
      style={{ willChange: 'transform' }}
    />,
    document.body
  );
}
