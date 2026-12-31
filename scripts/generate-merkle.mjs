#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const GOLDEN_CAIRO_TEST_ROOT = '0x3a1aa19e3e250fecad4949eb7bf5d12d3cb0b676d3a1347255481533dbba8ae';
const MAX_HOLDER_MULT_BPS = 20000;
const MAX_STARTER_INK = 10000;
const MAX_STARTER_PACKS = 20;
const TIER_NAMES = ['Initiate', 'Explorer', 'Veteran', 'Whale'];
const EVM_ADDRESS_RE = /^0x[0-9a-f]{40}$/;

const LANE_CONFIGS = {
  evm: {
    lane: 'evm',
    addressField: 'evmAddress',
    qaInputPath: path.join(__dirname, 'eligibility-input.json'),
    defaultScoredPath: path.join(ROOT_DIR, 'indexer/output/eligibility_scored.json'),
    shardsDir: path.join(ROOT_DIR, 'public/eligibility-proofs'),
    manifestOutputPath: path.join(ROOT_DIR, 'src/data/eligibilityMerkle.json'),
    shardKey: 'prefix2',
  },
  starknet: {
    lane: 'starknet',
    addressField: 'starknetAddress',
    qaInputPath: path.join(__dirname, 'starknet-eligibility-input.json'),
    defaultScoredPath: path.join(ROOT_DIR, 'indexer/output/starknet_eligibility_scored.json'),
    shardsDir: path.join(ROOT_DIR, 'public/starknet-eligibility-proofs'),
    manifestOutputPath: path.join(ROOT_DIR, 'src/data/starknetEligibilityMerkle.json'),
    shardKey: 'suffix2',
  },
};

function toHexFelt(value) {
  return '0x' + BigInt(value).toString(16);
}

export function normalizeStarknetAddress(addr) {
  return '0x' + BigInt(String(addr).trim()).toString(16).padStart(64, '0');
}

export function packStarterPacks(exp, adv, deg) {
  const two32 = 0x100000000n;
  return BigInt(exp) + BigInt(adv) * two32 + BigInt(deg) * two32 * two32;
}

export function computeEligibilityLeaf(evmAddress, multBps, starterInk, starterExp, starterAdv, starterDeg) {
  const evmFelt = BigInt(evmAddress);
  const packsFelt = packStarterPacks(starterExp, starterAdv, starterDeg);
  const h = hash.computePoseidonHashOnElements([
    evmFelt,
    BigInt(multBps),
    BigInt(starterInk),
    packsFelt,
  ]);
  return toHexFelt(h);
}

export function computeStarknetEligibilityLeaf(
  starknetWallet,
  multBps,
  starterInk,
  starterExp,
  starterAdv,
  starterDeg
) {
  return computeEligibilityLeaf(starknetWallet, multBps, starterInk, starterExp, starterAdv, starterDeg);
}

export function sortPairPoseidon(a, b) {
  const ba = BigInt(a);
  const bb = BigInt(b);
  const pair = ba <= bb ? [ba, bb] : [bb, ba];
  return toHexFelt(hash.computePoseidonHashOnElements(pair));
}

export function verifyPoseidonMerkleProof(leaf, proof, root) {
  let current = toHexFelt(leaf);
  for (const sibling of proof) {
    current = sortPairPoseidon(current, sibling);
  }
  return BigInt(current) === BigInt(root);
}

export function buildSortedPoseidonLevels(leaves, logPrefix = '', logProgress = false) {
  if (leaves.length === 0) {
    return [['0x0']];
  }
  const levels = [leaves.map((l) => toHexFelt(l))];
  let totalInternalNodes = 0;

  while (levels[levels.length - 1].length > 1) {
    const level = levels[levels.length - 1];
    const nextLevel = new Array(Math.ceil(level.length / 2));

    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : left;
      nextLevel[i >> 1] = sortPairPoseidon(left, right);
      totalInternalNodes += 1;
      if (logProgress && totalInternalNodes % 10000 === 0) {
        process.stdout.write(
          `\r[${logPrefix}] Hashed ${totalInternalNodes.toLocaleString()} internal nodes...`
        );
      }
    }

    levels.push(nextLevel);
  }

  if (logProgress && totalInternalNodes >= 10000) {
    process.stdout.write(` Done (${totalInternalNodes.toLocaleString()} nodes).\n`);
  }

  return levels;
}

export function getProofFromLevels(levels, leafIndex) {
  const proof = [];
  let idx = leafIndex;
  for (let lvl = 0; lvl < levels.length - 1; lvl += 1) {
    const level = levels[lvl];
    const sibIdx = idx ^ 1;
    proof.push(sibIdx < level.length ? level[sibIdx] : level[idx]);
    idx >>= 1;
  }
  return proof;
}

export function buildSortedPoseidonMerkleTree(leaves) {
  const levels = buildSortedPoseidonLevels(leaves, '', false);
  const root = levels[levels.length - 1][0];
  const proofs = leaves.map((_, idx) => getProofFromLevels(levels, idx));
  return { root, proofs };
}

function inferTierCode(entry) {
  if (Number.isInteger(entry.tierCode) && entry.tierCode >= 0 && entry.tierCode <= 3) {
    return entry.tierCode;
  }
  const label = String(entry.tier ?? entry.label ?? '').toLowerCase();
  if (label.includes('whale')) return 3;
  if (label.includes('veteran')) return 2;
  if (label.includes('explorer')) return 1;
  if (label.includes('initiate')) return 0;

  const multBps = Number(entry.multBps);
  if (multBps >= 19000) return 3;
  if (multBps >= 16500) return 2;
  if (multBps >= 14500) return 1;
  return 0;
}

function validateAndNormalizeEntry(raw, cfg, sourceLabel) {
  const rawAddr = raw[cfg.addressField];
  let address;
  if (cfg.lane === 'evm') {
    address = String(rawAddr ?? '').toLowerCase();
    if (!EVM_ADDRESS_RE.test(address)) {
      throw new Error(`Invalid evmAddress "${rawAddr}" in ${sourceLabel}`);
    }
  } else {
    try {
      address = normalizeStarknetAddress(rawAddr);
    } catch {
      throw new Error(`Invalid starknetAddress "${rawAddr}" in ${sourceLabel}`);
    }
    if (BigInt(address) === 0n) {
      throw new Error(`Zero starknetAddress in ${sourceLabel}`);
    }
  }

  const multBps = Number(raw.multBps);
  const starterInk = Number(raw.starterInk);
  const starterExp = Number(raw.starterExp);
  const starterAdv = Number(raw.starterAdv);
  const starterDeg = Number(raw.starterDeg);

  if (!Number.isInteger(multBps) || multBps < 10000 || multBps > MAX_HOLDER_MULT_BPS) {
    throw new Error(
      `Invalid multBps=${raw.multBps} for ${address} in ${sourceLabel} (expected 10000..${MAX_HOLDER_MULT_BPS})`
    );
  }
  for (const [k, v, max] of [
    ['starterInk', starterInk, MAX_STARTER_INK],
    ['starterExp', starterExp, MAX_STARTER_PACKS],
    ['starterAdv', starterAdv, MAX_STARTER_PACKS],
    ['starterDeg', starterDeg, MAX_STARTER_PACKS],
  ]) {
    if (!Number.isInteger(v) || v < 0 || v > max) {
      throw new Error(`Invalid ${k}=${v} for ${address} in ${sourceLabel} (expected 0..${max})`);
    }
  }

  const tierCode = inferTierCode(raw);
  const tier = TIER_NAMES[tierCode];
  const label = raw.label ? String(raw.label) : tier;
  const score = Number.isFinite(Number(raw.score)) ? Math.max(0, Math.round(Number(raw.score))) : 0;
  const percentileBps = Number.isFinite(Number(raw.percentileBps))
    ? Math.max(0, Math.min(10000, Math.round(Number(raw.percentileBps))))
    : 0;

  return {
    address,
    label,
    tier,
    tierCode,
    multBps,
    starterInk,
    starterExp,
    starterAdv,
    starterDeg,
    score,
    percentileBps,
  };
}

function getShardPrefixByte(address, shardKey) {
  if (shardKey === 'suffix2') {
    return parseInt(address.slice(-2), 16);
  }
  return parseInt(address.slice(2, 4), 16);
}

function buildLane(cfg, options) {
  const { customInputPath, qaOnly, verifyAll, cairoWhaleLeaf, cairoTestRoot } = options;
  const startedAt = Date.now();
  const tag = `Merkle:${cfg.lane}`;
  const inputPath = customInputPath || cfg.defaultScoredPath;

  const mergedByAddress = new Map();
  let scoreStats = null;
  let collections = [];

  if (!qaOnly) {
    if (fs.existsSync(inputPath)) {
      console.log(`\n[${tag}] Reading scored eligibility input: ${inputPath}`);
      const parsed = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
      const rows = Array.isArray(parsed) ? parsed : parsed.entries;
      if (!Array.isArray(rows)) {
        throw new Error(`Expected array or { entries: [] } in ${inputPath}`);
      }
      if (!Array.isArray(parsed)) {
        scoreStats = parsed.scoreStats ?? null;
        collections = Array.isArray(parsed.collections) ? parsed.collections : [];
      }
      for (const row of rows) {
        const entry = validateAndNormalizeEntry(row, cfg, path.basename(inputPath));
        mergedByAddress.set(entry.address, entry);
      }
      console.log(`[${tag}] Loaded ${mergedByAddress.size.toLocaleString()} scored wallets.`);
    } else if (customInputPath) {
      throw new Error(`Custom input file not found: ${inputPath}`);
    } else {
      console.warn(`[${tag}] Default scored file not found (${inputPath}); proceeding with QA wallets only.`);
    }
  }

  const qaAddresses = [];
  const qaAddressSet = new Set();
  if (fs.existsSync(cfg.qaInputPath)) {
    const qaRaw = JSON.parse(fs.readFileSync(cfg.qaInputPath, 'utf8'));
    for (const row of qaRaw) {
      const entry = validateAndNormalizeEntry(row, cfg, path.basename(cfg.qaInputPath));
      mergedByAddress.set(entry.address, entry);
      qaAddresses.push(entry.address);
      qaAddressSet.add(entry.address);
    }
  }
  console.log(
    `[${tag}] Merged ${qaAddresses.length} QA wallets. Total unique wallets: ${mergedByAddress.size.toLocaleString()}`
  );

  const tierCounts = { Whale: 0, Veteran: 0, Explorer: 0, Initiate: 0 };
  const normalizedEntries = [];
  let leafCount = 0;

  for (const entry of mergedByAddress.values()) {
    tierCounts[entry.tier] += 1;
    const leaf = computeEligibilityLeaf(
      entry.address,
      entry.multBps,
      entry.starterInk,
      entry.starterExp,
      entry.starterAdv,
      entry.starterDeg
    );
    normalizedEntries.push({ ...entry, leaf });
    leafCount += 1;
    if (leafCount % 10000 === 0) {
      process.stdout.write(`\r[${tag}] Computed ${leafCount.toLocaleString()} Poseidon leaves...`);
    }
  }
  if (leafCount >= 10000) {
    process.stdout.write(` Done (${leafCount.toLocaleString()} leaves).\n`);
  }

  normalizedEntries.sort((a, b) => {
    const ba = BigInt(a.leaf);
    const bb = BigInt(b.leaf);
    return ba < bb ? -1 : ba > bb ? 1 : 0;
  });

  console.log(`[${tag}] Building sorted-pair Poseidon Merkle tree (shardKey=${cfg.shardKey})...`);
  const levels = buildSortedPoseidonLevels(
    normalizedEntries.map((e) => e.leaf),
    tag,
    true
  );
  const root = levels[levels.length - 1][0];
  const treeDepth = levels.length - 1;

  const verifyIndices = new Set();
  if (verifyAll || normalizedEntries.length <= 2000) {
    for (let i = 0; i < normalizedEntries.length; i += 1) verifyIndices.add(i);
  } else {
    for (let i = 0; i < 50; i += 1) verifyIndices.add(i);
    for (let i = normalizedEntries.length - 50; i < normalizedEntries.length; i += 1) {
      verifyIndices.add(i);
    }
    const stride = Math.max(1, Math.floor(normalizedEntries.length / 1000));
    for (let i = 0; i < normalizedEntries.length; i += stride) {
      verifyIndices.add(i);
    }
    for (let i = 0; i < normalizedEntries.length; i += 1) {
      if (qaAddressSet.has(normalizedEntries[i].address)) verifyIndices.add(i);
    }
  }

  const shards = Array.from({ length: 256 }, () => ({}));
  let verifiedCount = 0;

  for (let i = 0; i < normalizedEntries.length; i += 1) {
    const entry = normalizedEntries[i];
    const proof = getProofFromLevels(levels, i);

    if (verifyIndices.has(i)) {
      if (!verifyPoseidonMerkleProof(entry.leaf, proof, root)) {
        throw new Error(`[${tag}] Proof verification failed for ${entry.address} (index ${i})`);
      }
      verifiedCount += 1;
    }

    const byte = getShardPrefixByte(entry.address, cfg.shardKey);
    const tuple =
      entry.label !== entry.tier
        ? [
            entry.multBps,
            entry.starterInk,
            entry.starterExp,
            entry.starterAdv,
            entry.starterDeg,
            entry.tierCode,
            entry.score,
            entry.percentileBps,
            proof,
            entry.label,
          ]
        : [
            entry.multBps,
            entry.starterInk,
            entry.starterExp,
            entry.starterAdv,
            entry.starterDeg,
            entry.tierCode,
            entry.score,
            entry.percentileBps,
            proof,
          ];
    shards[byte][entry.address] = tuple;
  }

  fs.mkdirSync(cfg.shardsDir, { recursive: true });
  let totalShardBytes = 0;
  let maxShardBytes = 0;
  let maxShardFile = '';
  let nonEmptyShards = 0;

  for (let b = 0; b < 256; b += 1) {
    const key = b.toString(16).padStart(2, '0');
    const fileName = `${key}.json`;
    const filePath = path.join(cfg.shardsDir, fileName);
    const payload = JSON.stringify(shards[b]);
    fs.writeFileSync(filePath, payload, 'utf8');
    const bytes = Buffer.byteLength(payload, 'utf8');
    totalShardBytes += bytes;
    if (bytes > 2) nonEmptyShards += 1;
    if (bytes > maxShardBytes) {
      maxShardBytes = bytes;
      maxShardFile = fileName;
    }
  }

  const manifest = {
    version: 2,
    lane: cfg.lane,
    root,
    generatedAt: new Date().toISOString(),
    totalWallets: normalizedEntries.length,
    treeDepth,
    shardPrefixLength: 2,
    shardKey: cfg.shardKey,
    cairoTestWhaleLeaf: cairoWhaleLeaf,
    cairoTestRoot,
    tierCounts,
    scoreStats,
    collections,
    qaAddresses,
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  fs.writeFileSync(path.join(cfg.shardsDir, 'manifest.json'), manifestJson, 'utf8');
  fs.mkdirSync(path.dirname(cfg.manifestOutputPath), { recursive: true });
  fs.writeFileSync(cfg.manifestOutputPath, manifestJson, 'utf8');

  const avgKb = totalShardBytes / 256 / 1024;
  console.log(`=== [${tag}] Export Complete ===`);
  console.log(`Total wallets:         ${normalizedEntries.length.toLocaleString()} (depth ${treeDepth})`);
  console.log(`Root:                  ${root}`);
  console.log(`Self-verified proofs:  ${verifiedCount.toLocaleString()} / ${normalizedEntries.length.toLocaleString()}`);
  console.log(
    `Tier counts:           Whale=${tierCounts.Whale}, Veteran=${tierCounts.Veteran}, Explorer=${tierCounts.Explorer}, Initiate=${tierCounts.Initiate}`
  );
  console.log(
    `Shards written:        256 (${nonEmptyShards} non-empty) | total=${(totalShardBytes / 1024 / 1024).toFixed(2)} MB | avg=${avgKb.toFixed(1)} KB | max=${maxShardFile} (${(maxShardBytes / 1024).toFixed(1)} KB)`
  );
  console.log(`Manifest size:         ${(Buffer.byteLength(manifestJson, 'utf8') / 1024).toFixed(2)} KB -> ${path.relative(ROOT_DIR, cfg.manifestOutputPath)}`);
  console.log(`Elapsed:               ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
}

function parseCliArgs(argv) {
  let lane = 'all';
  let customInputPath = null;
  let qaOnly = false;
  let verifyAll = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--qa-only') {
      qaOnly = true;
    } else if (arg === '--verify-all') {
      verifyAll = true;
    } else if (arg === '--lane' && argv[i + 1]) {
      lane = argv[i + 1].toLowerCase();
      i += 1;
    } else if (arg === '--input' && argv[i + 1]) {
      customInputPath = path.resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!['evm', 'starknet', 'all'].includes(lane)) {
    throw new Error(`Invalid --lane "${lane}". Expected evm, starknet, or all.`);
  }
  if (customInputPath && lane === 'all') {
    throw new Error('--input requires --lane evm or --lane starknet.');
  }

  return { lane, customInputPath, qaOnly, verifyAll };
}

function main() {
  const { lane, customInputPath, qaOnly, verifyAll } = parseCliArgs(process.argv.slice(2));

  // Always verify golden Cairo parity vector first
  const cairoWhaleLeaf = computeEligibilityLeaf(
    '0xfcad0b19bb29d4674531d6f115237e16afce377c',
    25000,
    600,
    1,
    1,
    1
  );
  const cairoTestRoot = sortPairPoseidon(cairoWhaleLeaf, '0x999999');
  if (BigInt(cairoTestRoot) !== BigInt(GOLDEN_CAIRO_TEST_ROOT)) {
    throw new Error(`Cairo golden root mismatch: got ${cairoTestRoot}, expected ${GOLDEN_CAIRO_TEST_ROOT}`);
  }
  if (!verifyPoseidonMerkleProof(cairoWhaleLeaf, ['0x999999'], cairoTestRoot)) {
    throw new Error('Cairo alignment self-test proof verification failed');
  }
  console.log(`[Merkle] Cairo golden 2-leaf test root MATCH: ${cairoTestRoot}`);

  const lanesToRun = lane === 'all' ? ['evm', 'starknet'] : [lane];
  for (const l of lanesToRun) {
    buildLane(LANE_CONFIGS[l], {
      customInputPath,
      qaOnly,
      verifyAll,
      cairoWhaleLeaf,
      cairoTestRoot,
    });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main();
}
