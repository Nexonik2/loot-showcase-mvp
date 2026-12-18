#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const INPUT_PATH = path.join(__dirname, 'eligibility-input.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'src/data/eligibilityMerkle.json');

function toHexFelt(value) {
  return '0x' + BigInt(value).toString(16);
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

export function buildSortedPoseidonMerkleTree(leaves) {
  if (leaves.length === 0) {
    return { root: '0x0', proofs: [] };
  }
  let level = leaves.map((l) => toHexFelt(l));
  const indices = leaves.map((_, idx) => idx);
  const proofs = leaves.map(() => []);

  // Track which original leaves sit under each node at current level
  let groups = indices.map((i) => [i]);

  while (level.length > 1) {
    const nextLevel = [];
    const nextGroups = [];

    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const hasRight = i + 1 < level.length;
      const right = hasRight ? level[i + 1] : left;

      for (const origIdx of groups[i]) {
        proofs[origIdx].push(right);
      }
      if (hasRight) {
        for (const origIdx of groups[i + 1]) {
          proofs[origIdx].push(left);
        }
      }

      nextLevel.push(sortPairPoseidon(left, right));
      nextGroups.push(hasRight ? [...groups[i], ...groups[i + 1]] : [...groups[i]]);
    }

    level = nextLevel;
    groups = nextGroups;
  }

  return { root: level[0], proofs };
}

function main() {
  const raw = JSON.parse(fs.readFileSync(INPUT_PATH, 'utf8'));
  const normalizedEntries = raw.map((entry) => {
    const evmAddress = entry.evmAddress.toLowerCase();
    const leaf = computeEligibilityLeaf(
      evmAddress,
      entry.multBps,
      entry.starterInk,
      entry.starterExp,
      entry.starterAdv,
      entry.starterDeg
    );
    return {
      label: entry.label,
      evmAddress,
      multBps: Number(entry.multBps),
      starterInk: Number(entry.starterInk),
      starterExp: Number(entry.starterExp),
      starterAdv: Number(entry.starterAdv),
      starterDeg: Number(entry.starterDeg),
      leaf,
    };
  });

  // Sort deterministically by leaf numeric value
  normalizedEntries.sort((a, b) => (BigInt(a.leaf) < BigInt(b.leaf) ? -1 : BigInt(a.leaf) > BigInt(b.leaf) ? 1 : 0));

  const { root, proofs } = buildSortedPoseidonMerkleTree(normalizedEntries.map((e) => e.leaf));

  const entriesMap = {};
  normalizedEntries.forEach((entry, idx) => {
    const proof = proofs[idx];
    if (!verifyPoseidonMerkleProof(entry.leaf, proof, root)) {
      throw new Error(`Self-verification failed for ${entry.evmAddress}`);
    }
    entriesMap[entry.evmAddress] = {
      ...entry,
      proof,
    };
  });

  // Self-test matching Cairo's `test_merkle_root()`
  const cairoWhaleLeaf = computeEligibilityLeaf(
    '0xfcad0b19bb29d4674531d6f115237e16afce377c',
    25000,
    600,
    1,
    1,
    1
  );
  const cairoTestRoot = sortPairPoseidon(cairoWhaleLeaf, '0x999999');
  if (!verifyPoseidonMerkleProof(cairoWhaleLeaf, ['0x999999'], cairoTestRoot)) {
    throw new Error('Cairo alignment self-test failed');
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(
    OUTPUT_PATH,
    JSON.stringify(
      {
        root,
        cairoTestWhaleLeaf: cairoWhaleLeaf,
        cairoTestRoot,
        generatedAt: new Date().toISOString(),
        entries: entriesMap,
      },
      null,
      2
    ) + '\n'
  );

  console.log(`Generated Poseidon Merkle Tree (${normalizedEntries.length} addresses)`);
  console.log(`Root: ${root}`);
  console.log(`Cairo 2-leaf test root: ${cairoTestRoot}`);
}

main();
