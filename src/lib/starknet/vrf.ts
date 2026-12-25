// src/lib/starknet/vrf.ts
// Browser-safe Stark-curve Chaum-Pedersen DLEQ ECVRF client & verifier.
// Bit-for-bit parity with contracts/src/vrf.cairo and server/vrfSigner.mjs.

import { ec } from 'starknet';

const { Point } = ec.starkCurve;
const Fp = Point.Fp;
const CURVE = Point.CURVE();
const STARK_ORDER = CURVE.n;

export const VRF_FALLBACK_BLOCKS = 100;

export type VrfCommitKind = 'pack' | 'forge';

export interface VrfProof {
  gamma_x: string;
  gamma_y: string;
  c: string;
  s: string;
}

export interface PendingPackCommit {
  commitId: string;
  commitBlock: number;
  packType: number;
  count: number;
  bias: number;
  baseNonce: number;
}

export interface PendingForgeCommit {
  commitId: string;
  commitBlock: number;
  recipeCount: number;
  baseNonce: string;
  recipes: Array<[number, number, number]>;
}

export interface VrfRevealResult {
  proof: VrfProof;
  output: string;
  commitId: string;
  commitBlock: number;
  msgHash: string;
  publicKey: { x: string; y: string };
}

export function encodeVrfShortString(str: string): bigint {
  let value = 0n;
  for (let i = 0; i < str.length; i += 1) {
    value = (value << 8n) + BigInt(str.charCodeAt(i));
  }
  return value;
}

export const VRF_DOMAIN_INPUT = encodeVrfShortString('LOOT_SHOWCASE_VRF_V1');
export const VRF_DOMAIN_H2C = encodeVrfShortString('LOOT_VRF_H2C_V1');
export const VRF_DOMAIN_DLEQ = encodeVrfShortString('LOOT_VRF_DLEQ_V1');
export const VRF_DOMAIN_OUT = encodeVrfShortString('LOOT_VRF_OUT_V1');
export const VRF_DOMAIN_NONCE = encodeVrfShortString('LOOT_VRF_NONCE_V1');
export const VRF_DOMAIN_PACK_PAYLOAD = encodeVrfShortString('LOOT_PACK_PAYLOAD_V1');
export const VRF_DOMAIN_FORGE_PAYLOAD = encodeVrfShortString('LOOT_FORGE_PAYLOAD_V1');
export const VRF_KIND_PACK = encodeVrfShortString('PACK');
export const VRF_KIND_FORGE = encodeVrfShortString('FORGE');

function toFeltBigInt(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(value);
  const s = value.trim();
  if (/^0x[0-9a-fA-F]+$/.test(s) || /^[0-9]+$/.test(s)) {
    return BigInt(s);
  }
  return encodeVrfShortString(s);
}

function toFeltHex(value: string | number | bigint): string {
  return `0x${toFeltBigInt(value).toString(16)}`;
}

function poseidonMany(elements: ReadonlyArray<string | number | bigint>): bigint {
  return ec.starkCurve.poseidonHashMany(elements.map(toFeltBigInt));
}

export function packForgeRecipe(b1: number, b2: number, b3: number): bigint {
  return BigInt(b1) + (BigInt(b2) << 16n) + (BigInt(b3) << 32n);
}

export function computePackPayloadHash(params: {
  packType: number;
  count: number;
  bias: number;
  baseNonce: number;
}): bigint {
  return poseidonMany([
    VRF_DOMAIN_PACK_PAYLOAD,
    params.packType,
    params.count,
    params.bias,
    params.baseNonce,
  ]);
}

export function computeForgePayloadHash(params: {
  baseNonce: string | number | bigint;
  recipes: ReadonlyArray<readonly [number, number, number]>;
}): bigint {
  const packed = params.recipes.map(([b1, b2, b3]) => packForgeRecipe(b1, b2, b3));
  return poseidonMany([
    VRF_DOMAIN_FORGE_PAYLOAD,
    params.baseNonce,
    params.recipes.length,
    ...packed,
  ]);
}

export function computeVrfInputHash(params: {
  contractAddress: string;
  chainId: string | bigint;
  player: string;
  kind: VrfCommitKind;
  commitId: string | number | bigint;
  commitBlock: number | bigint;
  payloadHash: string | bigint;
}): bigint {
  const kindFelt = params.kind === 'pack' ? VRF_KIND_PACK : VRF_KIND_FORGE;
  return poseidonMany([
    VRF_DOMAIN_INPUT,
    params.contractAddress,
    params.chainId,
    params.player,
    kindFelt,
    params.commitId,
    params.commitBlock,
    params.payloadHash,
  ]);
}

export function hashToCurve(msgHash: string | bigint): {
  x: bigint;
  y: bigint;
  counter: number;
} {
  const msg = toFeltBigInt(msgHash);
  for (let counter = 0n; counter < 256n; counter += 1n) {
    const x = poseidonMany([VRF_DOMAIN_H2C, msg, counter]);
    const rhs = Fp.add(Fp.add(Fp.pow(x, 3n), Fp.mul(CURVE.a, x)), CURVE.b);
    try {
      const y = Fp.sqrt(rhs);
      const evenY = (y & 1n) === 1n ? Fp.neg(y) : y;
      const point = Point.fromAffine({ x, y: evenY });
      point.assertValidity();
      return { x, y: evenY, counter: Number(counter) };
    } catch {
      // Non-residue x-coordinate; increment counter
    }
  }
  throw new Error('H2C failed');
}

function computeDleqChallenge(params: {
  msgHash: bigint;
  pkX: bigint;
  pkY: bigint;
  hX: bigint;
  hY: bigint;
  gammaX: bigint;
  gammaY: bigint;
  uX: bigint;
  uY: bigint;
  vX: bigint;
  vY: bigint;
}): bigint {
  return (
    poseidonMany([
      VRF_DOMAIN_DLEQ,
      params.msgHash,
      params.pkX,
      params.pkY,
      params.hX,
      params.hY,
      params.gammaX,
      params.gammaY,
      params.uX,
      params.uY,
      params.vX,
      params.vY,
    ]) % STARK_ORDER
  );
}

export function getVrfPublicKey(secretKey: string | bigint): {
  x: bigint;
  y: bigint;
  xHex: string;
  yHex: string;
} {
  const sk = toFeltBigInt(secretKey);
  if (sk <= 0n || sk >= STARK_ORDER) {
    throw new Error('Invalid VRF secret key');
  }
  const pk = Point.BASE.multiply(sk).toAffine();
  return { x: pk.x, y: pk.y, xHex: toFeltHex(pk.x), yHex: toFeltHex(pk.y) };
}

export function proveEcvrf(
  secretKey: string | bigint,
  msgHash: string | bigint
): {
  proof: VrfProof;
  output: string;
  publicKey: { x: string; y: string };
} {
  const sk = toFeltBigInt(secretKey);
  if (sk <= 0n || sk >= STARK_ORDER) {
    throw new Error('Invalid VRF secret key');
  }
  const msg = toFeltBigInt(msgHash);
  const pk = Point.BASE.multiply(sk).toAffine();
  const hCoords = hashToCurve(msg);
  const hPoint = Point.fromAffine({ x: hCoords.x, y: hCoords.y });
  const gamma = hPoint.multiply(sk).toAffine();

  for (let nonceCounter = 0n; nonceCounter < 1024n; nonceCounter += 1n) {
    const k = poseidonMany([VRF_DOMAIN_NONCE, sk, msg, nonceCounter]) % STARK_ORDER;
    if (k === 0n) continue;

    const u = Point.BASE.multiply(k).toAffine();
    const v = hPoint.multiply(k).toAffine();
    const c = computeDleqChallenge({
      msgHash: msg,
      pkX: pk.x,
      pkY: pk.y,
      hX: hCoords.x,
      hY: hCoords.y,
      gammaX: gamma.x,
      gammaY: gamma.y,
      uX: u.x,
      uY: u.y,
      vX: v.x,
      vY: v.y,
    });
    if (c === 0n) continue;

    const s = (k + c * sk) % STARK_ORDER;
    if (s === 0n) continue;

    const output = poseidonMany([VRF_DOMAIN_OUT, gamma.x, gamma.y]);
    return {
      proof: {
        gamma_x: toFeltHex(gamma.x),
        gamma_y: toFeltHex(gamma.y),
        c: toFeltHex(c),
        s: toFeltHex(s),
      },
      output: toFeltHex(output),
      publicKey: { x: toFeltHex(pk.x), y: toFeltHex(pk.y) },
    };
  }

  throw new Error('Failed to generate ECVRF nonce');
}

export function verifyEcvrfProof(params: {
  pkX: string | bigint;
  pkY: string | bigint;
  msgHash: string | bigint;
  proof: VrfProof;
}): { valid: boolean; output?: string; reason?: string } {
  try {
    const pkPoint = Point.fromAffine({
      x: toFeltBigInt(params.pkX),
      y: toFeltBigInt(params.pkY),
    });
    pkPoint.assertValidity();

    const gammaX = toFeltBigInt(params.proof.gamma_x);
    const gammaY = toFeltBigInt(params.proof.gamma_y);
    const gammaPoint = Point.fromAffine({ x: gammaX, y: gammaY });
    gammaPoint.assertValidity();

    const c = toFeltBigInt(params.proof.c);
    const s = toFeltBigInt(params.proof.s);
    if (c < 1n || c >= STARK_ORDER) return { valid: false, reason: 'Invalid VRF challenge' };
    if (s < 1n || s >= STARK_ORDER) return { valid: false, reason: 'Invalid VRF response' };

    const msg = toFeltBigInt(params.msgHash);
    const hCoords = hashToCurve(msg);
    const hPoint = Point.fromAffine({ x: hCoords.x, y: hCoords.y });

    const uProj = Point.BASE.multiply(s).subtract(pkPoint.multiply(c));
    const vProj = hPoint.multiply(s).subtract(gammaPoint.multiply(c));
    if (uProj.is0() || vProj.is0()) return { valid: false, reason: 'Invalid VRF proof' };

    const u = uProj.toAffine();
    const v = vProj.toAffine();

    const expectedC = computeDleqChallenge({
      msgHash: msg,
      pkX: pkPoint.x,
      pkY: pkPoint.y,
      hX: hCoords.x,
      hY: hCoords.y,
      gammaX,
      gammaY,
      uX: u.x,
      uY: u.y,
      vX: v.x,
      vY: v.y,
    });
    if (expectedC === 0n || expectedC !== c) {
      return { valid: false, reason: 'Invalid VRF proof' };
    }

    const output = poseidonMany([VRF_DOMAIN_OUT, gammaX, gammaY]);
    return { valid: true, output: toFeltHex(output) };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Invalid VRF proof' };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function requestVrfProof(params: {
  endpointUrl: string;
  player: string;
  kind: VrfCommitKind;
  contractAddress: string;
  maxRetries?: number;
  retryDelayMs?: number;
}): Promise<VrfRevealResult> {
  const maxRetries = params.maxRetries ?? 4;
  const retryDelayMs = params.retryDelayMs ?? 350;

  let lastError = 'VRF reveal request failed';
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fetch(params.endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        player: params.player,
        kind: params.kind,
        contractAddress: params.contractAddress,
      }),
    });

    if (res.status === 404 && attempt < maxRetries) {
      await sleep(retryDelayMs);
      continue;
    }

    let body: (Partial<VrfRevealResult> & { error?: string }) | null = null;
    try {
      body = (await res.json()) as Partial<VrfRevealResult> & { error?: string };
    } catch {
      body = null;
    }

    if (!res.ok) {
      lastError = body?.error || `VRF reveal server returned HTTP ${res.status}`;
      throw new Error(lastError);
    }

    if (
      !body?.proof?.gamma_x ||
      !body.proof.gamma_y ||
      !body.proof.c ||
      !body.proof.s ||
      !body.msgHash
    ) {
      throw new Error('Malformed ECVRF proof payload from reveal server');
    }

    return body as VrfRevealResult;
  }

  throw new Error(lastError);
}
