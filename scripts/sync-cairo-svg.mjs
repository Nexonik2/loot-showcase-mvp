#!/usr/bin/env node
// scripts/sync-cairo-svg.mjs
// Auto-generates contracts/src/svg_vectors.cairo directly from src/lib/badgeVectors.ts
// so onchain SVG rendering stays bit-for-bit aligned with BadgeCard.tsx.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT_DIR, 'contracts/src/svg_vectors.cairo');

function esc(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function fmtNum(n) {
  return Number(n.toFixed(3)).toString();
}

function compactPath(d) {
  return String(d).replace(/\s+/g, ' ').trim();
}

function buildMaskContent(layers) {
  let s = '';
  for (const l of layers) {
    const isWash = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !isWash && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    if (!hasSolidFill && !hasStroke) continue;
    const d = compactPath(l.d);
    s += `<path d='${d}' fill='${hasSolidFill ? '#fff' : 'none'}'`;
    if (l.fillRule) s += ` fill-rule='${l.fillRule}'`;
    if (hasStroke) {
      s += ` stroke='#fff' stroke-width='${fmtNum(l.strokeWidth ?? 1.8)}'`;
    }
    s += `/>`;
  }

  let cutFill = '';
  for (const l of layers) {
    const isWash = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !isWash && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    if (!hasSolidFill || hasStroke) continue;
    const d = compactPath(l.d);
    cutFill += `<path d='${d}' fill='#000'`;
    if (l.fillRule) cutFill += ` fill-rule='${l.fillRule}'`;
    cutFill += `/>`;
  }
  if (cutFill) s += `<g transform='translate(1.25,1.45)'>${cutFill}</g>`;

  let cutStroke = '';
  for (const l of layers) {
    const isWash = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !isWash && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    if (!hasStroke) continue;
    const d = compactPath(l.d);
    cutStroke += `<path d='${d}' fill='${hasSolidFill ? '#000' : 'none'}'`;
    if (l.fillRule) cutStroke += ` fill-rule='${l.fillRule}'`;
    cutStroke += ` stroke='#000' stroke-width='${fmtNum(l.strokeWidth ?? 1.8)}'/>`;
  }
  if (cutStroke) s += `<g transform='translate(0.75,0.9)'>${cutStroke}</g>`;
  return s;
}

function buildRecessWall(layers) {
  let s = '';
  for (const l of layers) {
    const isWash = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !isWash && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    if (!hasSolidFill && !hasStroke) continue;
    const d = compactPath(l.d);
    s += `<path d='${d}' fill='${hasSolidFill ? '#000' : 'none'}'`;
    if (l.fillRule) s += ` fill-rule='${l.fillRule}'`;
    if (hasStroke) {
      s += ` stroke='#000' stroke-width='${fmtNum((l.strokeWidth ?? 1.8) + 0.55)}'`;
    }
    s += `/>`;
  }
  return s ? `<g transform='translate(-0.75,-0.9)' opacity='0.92'>${s}</g>` : '';
}

function emitRecessRimParts(layers) {
  const parts = [];
  let buf = '';
  for (const l of layers) {
    const isWash = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !isWash && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    if (!hasSolidFill && !hasStroke) continue;
    const d = compactPath(l.d);
    buf += `<path d='${d}'`;
    if (hasSolidFill) {
      buf += ` fill='`;
      parts.push({ kind: 'lit', val: buf });
      buf = `'`;
      parts.push({ kind: 'bezelLight' });
    } else {
      buf += ` fill='none'`;
    }
    if (l.fillRule) buf += ` fill-rule='${l.fillRule}'`;
    if (hasStroke) {
      buf += ` stroke='`;
      parts.push({ kind: 'lit', val: buf });
      buf = `' stroke-width='${fmtNum(l.strokeWidth ?? 1.8)}'/>`;
      parts.push({ kind: 'bezelLight' });
    } else {
      buf += `/>`;
    }
  }
  if (buf) parts.push({ kind: 'lit', val: buf });
  return parts;
}

function emitWashParts(layers) {
  const parts = [];
  let buf = '';
  for (const l of layers) {
    if (!(l.fill === 'currentColor' && l.fillOpacity !== undefined && l.fillOpacity < 0.5)) {
      continue;
    }
    const d = compactPath(l.d);
    const fr = l.fillRule ? ` fill-rule='${l.fillRule}'` : '';
    buf += `<path d='${d}' fill='#000' fill-opacity='${fmtNum(l.fillOpacity * 0.45)}'${fr}/>`;
    buf += `<path d='${d}' fill='`;
    parts.push({ kind: 'lit', val: buf });
    parts.push({ kind: 'innerRim' });
    buf = `' fill-opacity='${fmtNum(l.fillOpacity * 0.55)}'${fr}/>`;
  }
  if (buf) parts.push({ kind: 'lit', val: buf });
  return parts;
}

function emitBodyParts(layers) {
  const parts = [];
  let buf = '';
  for (const l of layers) {
    const suppressWashFill = l.fillOpacity !== undefined && l.fillOpacity < 0.5;
    const hasSolidFill = !suppressWashFill && l.fill === 'currentColor';
    const hasStroke = Boolean(l.stroke && l.stroke !== 'none');
    const d = compactPath(l.d);
    buf += `<path d='${d}'`;
    if (hasSolidFill) {
      buf += ` fill='url(#`;
      parts.push({ kind: 'lit', val: buf });
      parts.push({ kind: 'gradId' });
      buf = `)'`;
      if (l.fillOpacity !== undefined) buf += ` fill-opacity='${fmtNum(l.fillOpacity)}'`;
    } else {
      buf += ` fill='none'`;
    }
    if (l.fillRule) buf += ` fill-rule='${l.fillRule}'`;
    if (hasStroke) {
      buf += ` stroke='url(#`;
      parts.push({ kind: 'lit', val: buf });
      parts.push({ kind: 'gradId' });
      buf = `)' stroke-width='${fmtNum(l.strokeWidth ?? 1.8)}'`;
      if (l.strokeOpacity !== undefined) buf += ` stroke-opacity='${fmtNum(l.strokeOpacity)}'`;
      buf += `/>`;
    } else {
      buf += `/>`;
    }
  }
  if (buf) parts.push({ kind: 'lit', val: buf });
  return parts;
}

function formatPartCalls(parts, indent = '        ') {
  return parts
    .map((p) => {
      if (p.kind === 'lit') return `${indent}out.append(@"${esc(p.val)}");`;
      if (p.kind === 'bezelLight') return `${indent}out.append(bezel_light);`;
      if (p.kind === 'innerRim') return `${indent}out.append(inner_rim);`;
      if (p.kind === 'gradId') return `${indent}out.append(grad_id);`;
      return '';
    })
    .join('\n');
}

function buildBranchFn(fnName, extraParams, entries, bodyFn) {
  const lines = [`pub fn ${fnName}(ref out: ByteArray, project: u8${extraParams}) {`];
  entries.forEach((entry, idx) => {
    const cond =
      idx === 0
        ? `if project == ${entry.id} {`
        : idx === entries.length - 1
          ? `} else {`
          : `} else if project == ${entry.id} {`;
    lines.push(`    ${cond}`);
    lines.push(bodyFn(entry));
  });
  lines.push('    }');
  lines.push('}');
  return lines.join('\n');
}

async function main() {
  const server = await createServer({
    root: ROOT_DIR,
    configFile: path.join(ROOT_DIR, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
  });

  try {
    const storeMod = await server.ssrLoadModule('/src/store/useShowcaseStore.ts');
    const vecMod = await server.ssrLoadModule('/src/lib/badgeVectors.ts');
    const { LOOT_PROJECTS, STANDARD_SHAPES } = storeMod;
    const { SHAPE_VECTORS, PROJECT_ICON_VECTORS, getTierSvgPalette, formatBadgeProjectName } = vecMod;

    const projectKeys = [...LOOT_PROJECTS, 'wildcard'];
    const shapeKeys = [...STANDARD_SHAPES, 'wildcard'];

    const crestEntries = projectKeys.map((key, id) => {
      const layers = PROJECT_ICON_VECTORS[key.toLowerCase()];
      if (!layers) throw new Error(`Missing crest vector for project: ${key}`);
      return {
        id,
        key,
        displayName: formatBadgeProjectName(key, key === 'wildcard'),
        layers,
      };
    });

    const outLines = [];
    outLines.push('// AUTO-GENERATED by scripts/sync-cairo-svg.mjs from src/lib/badgeVectors.ts.');
    outLines.push('// Do NOT edit manually — run `npm run svg:sync` after changing badgeVectors.ts.');
    outLines.push('');
    outLines.push('#[derive(Drop)]');
    outLines.push('pub struct TierPalette {');
    outLines.push('    pub stroke: ByteArray,');
    outLines.push('    pub stroke_outer_width: ByteArray,');
    outLines.push('    pub stroke_bezel_width: ByteArray,');
    outLines.push('    pub inner_rim: ByteArray,');
    outLines.push('    pub bezel_light: ByteArray,');
    outLines.push('    pub bezel_mid: ByteArray,');
    outLines.push('    pub bezel_dark: ByteArray,');
    outLines.push('    pub plate_center: ByteArray,');
    outLines.push('    pub plate_edge: ByteArray,');
    outLines.push('    pub crest_top: ByteArray,');
    outLines.push('    pub crest_mid: ByteArray,');
    outLines.push('    pub crest_bottom: ByteArray,');
    outLines.push('    pub etching_opacity: ByteArray,');
    outLines.push('    pub etching_tick_opacity: ByteArray,');
    outLines.push('    pub etching_ring_opacity: ByteArray,');
    outLines.push('    pub has_etching: bool,');
    outLines.push('    pub has_sunburst: bool,');
    outLines.push('    pub halo_opacity: ByteArray,');
    outLines.push('}');
    outLines.push('');

    // Shape paths
    outLines.push('pub fn get_shape_outer_path(shape: u8) -> ByteArray {');
    shapeKeys.forEach((key, idx) => {
      const cond = idx === 0 ? `if shape == ${idx} {` : idx === shapeKeys.length - 1 ? `} else {` : `} else if shape == ${idx} {`;
      outLines.push(`    ${cond} "${esc(compactPath(SHAPE_VECTORS[key].outerPath))}"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    outLines.push('pub fn get_shape_inner_rim_path(shape: u8) -> ByteArray {');
    shapeKeys.forEach((key, idx) => {
      const cond = idx === 0 ? `if shape == ${idx} {` : idx === shapeKeys.length - 1 ? `} else {` : `} else if shape == ${idx} {`;
      outLines.push(`    ${cond} "${esc(compactPath(SHAPE_VECTORS[key].innerRimPath))}"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    outLines.push('pub fn get_shape_etch_transform(shape: u8) -> ByteArray {');
    shapeKeys.forEach((key, idx) => {
      const spec = SHAPE_VECTORS[key];
      const cond = idx === 0 ? `if shape == ${idx} {` : idx === shapeKeys.length - 1 ? `} else {` : `} else if shape == ${idx} {`;
      outLines.push(`    ${cond} "translate(${spec.crestCenter.x},${spec.crestCenter.y})"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    outLines.push('pub fn get_shape_crest_transform(shape: u8) -> ByteArray {');
    shapeKeys.forEach((key, idx) => {
      const spec = SHAPE_VECTORS[key];
      const cond = idx === 0 ? `if shape == ${idx} {` : idx === shapeKeys.length - 1 ? `} else {` : `} else if shape == ${idx} {`;
      outLines.push(
        `    ${cond} "translate(${spec.crestCenter.x},${spec.crestCenter.y}) scale(${spec.crestScale}) translate(-50,-50)"`
      );
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    // Names
    outLines.push('pub fn get_project_name(project: u8) -> ByteArray {');
    crestEntries.forEach((entry, idx) => {
      const cond = idx === 0 ? `if project == ${idx} {` : idx === crestEntries.length - 1 ? `} else {` : `} else if project == ${idx} {`;
      outLines.push(`    ${cond} "${esc(entry.displayName)}"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    const shapeNames = ['Circle', 'Square', 'Triangle', 'Hexagon', 'Wildcard'];
    outLines.push('pub fn get_shape_name(shape: u8) -> ByteArray {');
    shapeNames.forEach((name, idx) => {
      const cond = idx === 0 ? `if shape == ${idx} {` : idx === shapeNames.length - 1 ? `} else {` : `} else if shape == ${idx} {`;
      outLines.push(`    ${cond} "${name}"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    const tierNames = ['Legendary', 'Epic', 'Rare', 'Uncommon', 'Common'];
    outLines.push('pub fn get_tier_name(tier: u8) -> ByteArray {');
    tierNames.forEach((name, idx) => {
      const t = idx + 1;
      const cond = idx === 0 ? `if tier == ${t} {` : idx === tierNames.length - 1 ? `} else {` : `} else if tier == ${t} {`;
      outLines.push(`    ${cond} "${name}"`);
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    // Tier palette
    outLines.push('pub fn get_tier_palette(tier: u8, is_wildcard: bool) -> TierPalette {');
    outLines.push('    let use_wc_pearl = is_wildcard && tier > 1;');
    outLines.push('    let crest_top_wc: ByteArray = "#fffbeb";');
    outLines.push('    let crest_mid_wc: ByteArray = "#fde68a";');
    outLines.push('    let crest_bot_wc: ByteArray = "#b48a3e";');
    [1, 2, 3, 4, 5].forEach((t, idx) => {
      const p = getTierSvgPalette(t);
      const cond = idx === 0 ? `if tier == ${t} {` : idx === 4 ? `} else {` : `} else if tier == ${t} {`;
      const baseEtch = p.etchingOpacity;
      outLines.push(`    ${cond}`);
      outLines.push(`        let etch_op: ByteArray = if is_wildcard && ${baseEtch === 0 ? 'true' : 'false'} { "0.1" } else { "${fmtNum(baseEtch)}" };`);
      outLines.push(`        let tick_op: ByteArray = if is_wildcard && ${baseEtch === 0 ? 'true' : 'false'} { "0.16" } else { "${fmtNum(baseEtch * 1.6)}" };`);
      outLines.push(`        let ring_op: ByteArray = if is_wildcard && ${baseEtch === 0 ? 'true' : 'false'} { "0.14" } else { "${fmtNum(baseEtch * 1.4)}" };`);
      outLines.push('        TierPalette {');
      outLines.push(`            stroke: "${p.stroke}",`);
      outLines.push(`            stroke_outer_width: "${fmtNum(p.strokeWidth + 1.8)}",`);
      outLines.push(`            stroke_bezel_width: "${fmtNum(p.strokeWidth + 0.5)}",`);
      outLines.push(`            inner_rim: "${p.innerRim}",`);
      outLines.push(`            bezel_light: "${p.bezelLight}",`);
      outLines.push(`            bezel_mid: "${p.bezelMid}",`);
      outLines.push(`            bezel_dark: "${p.bezelDark}",`);
      outLines.push(`            plate_center: "${p.plateCenter}",`);
      outLines.push(`            plate_edge: "${p.plateEdge}",`);
      outLines.push(`            crest_top: if use_wc_pearl { crest_top_wc } else { "${p.crestTop}" },`);
      outLines.push(`            crest_mid: if use_wc_pearl { crest_mid_wc } else { "${p.crestMid}" },`);
      outLines.push(`            crest_bottom: if use_wc_pearl { crest_bot_wc } else { "${p.crestBottom}" },`);
      outLines.push('            etching_opacity: etch_op,');
      outLines.push('            etching_tick_opacity: tick_op,');
      outLines.push('            etching_ring_opacity: ring_op,');
      outLines.push(`            has_etching: ${t <= 3 ? 'true' : 'is_wildcard'},`);
      outLines.push(`            has_sunburst: ${t <= 2 ? 'true' : 'is_wildcard'},`);
      outLines.push(`            halo_opacity: "${t === 1 ? '0.16' : '0.1'}",`);
      outLines.push('        }');
    });
    outLines.push('    }');
    outLines.push('}');
    outLines.push('');

    // Crest emitter functions
    outLines.push(
      buildBranchFn('append_crest_mask_content', '', crestEntries, (entry) => {
        return `        out.append(@"${esc(buildMaskContent(entry.layers))}");`;
      })
    );
    outLines.push('');

    outLines.push(
      buildBranchFn('append_crest_recess_wall', '', crestEntries, (entry) => {
        return `        out.append(@"${esc(buildRecessWall(entry.layers))}");`;
      })
    );
    outLines.push('');

    outLines.push(
      buildBranchFn(
        'append_crest_recess_rim',
        ', bezel_light: @ByteArray',
        crestEntries,
        (entry) => {
          const pre = "        out.append(@\"<g transform='translate(0.65,0.8)' opacity='0.68'>\");";
          const mid = formatPartCalls(emitRecessRimParts(entry.layers));
          const post = '        out.append(@"</g>");';
          return [pre, mid, post].filter(Boolean).join('\n');
        }
      )
    );
    outLines.push('');

    outLines.push(
      buildBranchFn('append_crest_washes', ', inner_rim: @ByteArray', crestEntries, (entry) => {
        const parts = emitWashParts(entry.layers);
        if (parts.length === 0) return '        let _ = inner_rim;';
        return formatPartCalls(parts);
      })
    );
    outLines.push('');

    outLines.push(
      buildBranchFn('append_crest_body', ', grad_id: @ByteArray', crestEntries, (entry) => {
        return formatPartCalls(emitBodyParts(entry.layers));
      })
    );
    outLines.push('');

    fs.writeFileSync(OUT_PATH, outLines.join('\n'));
    const bytes = fs.statSync(OUT_PATH).size;
    console.log(`Generated ${OUT_PATH} (${crestEntries.length} crests, ${bytes} bytes)`);
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error('sync-cairo-svg failed:', err);
  process.exit(1);
});
