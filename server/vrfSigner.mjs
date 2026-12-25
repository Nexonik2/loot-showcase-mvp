// server/vrfSigner.mjs
// Stateless Stark-curve Chaum-Pedersen DLEQ ECVRF prover & verifier.
// Bit-for-bit parity with contracts/src/vrf.cairo and src/lib/starknet/vrf.ts.

import { BlockTag, RpcProvider, ec } from 'starknet';

const { Point } = ec.starkCurve;
const Fp = Point.Fp;
const CURVE = Point.CURVE();
const STARK_ORDER = CURVE.n;

export const VRF_FALLBACK_BLOCKS = 100;

export function encodeShortString(str) {
  let value = 0n;
  for (let i = 0; i < str.length; i += 1) {
    value = (value << 8n) + BigInt(str.charCodeAt(i));
  }
  return value;
}

export const VRF_DOMAIN_INPUT = encodeShortString('LOOT_SHOWCASE_VRF_V1');
export const VRF_DOMAIN_H2C = encodeShortString('LOOT_VRF_H2C_V1');
export const VRF_DOMAIN_DLEQ = encodeShortString('LOOT_VRF_DLEQ_V1');
export const VRF_DOMAIN_OUT = encodeShortString('LOOT_VRF_OUT_V1');
export const VRF_DOMAIN_FALLBACK = encodeShortString('LOOT_VRF_FALLBACK_V1');
export const VRF_DOMAIN_NONCE = encodeShortString('LOOT_VRF_NONCE_V1');
export const VRF_DOMAIN_PACK_PAYLOAD = encodeShortString('LOOT_PACK_PAYLOAD_V1');
export const VRF_DOMAIN_FORGE_PAYLOAD = encodeShortString('LOOT_FORGE_PAYLOAD_V1');

export const VRF_KIND_PACK = encodeShortString('PACK');
export const VRF_KIND_FORGE = encodeShortString('FORGE');

export function toFeltBigInt(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(value);
  const s = String(value).trim();
  if (/^0x[0-9a-fA-F]+$/.test(s) || /^[0-9]+$/.test(s)) {
    return BigInt(s);
  }
  return encodeShortString(s);
}

export function toFeltHex(value) {
  return `0x${toFeltBigInt(value).toString(16)}`;
}

function isValidAddressHex(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^0x[0-9a-fA-F]{1,64}$/.test(trimmed) && BigInt(trimmed) > 0n;
}

function poseidonMany(elements) {
  return ec.starkCurve.poseidonHashMany(elements.map(toFeltBigInt));
}

function normalizeSecretKey(secretKey) {
  const sk = toFeltBigInt(secretKey);
  if (sk <= 0n || sk >= STARK_ORDER) {
    throw new Error('Invalid VRF secret key (must be in [1, N-1])');
  }
  return sk;
}

export function packForgeRecipe(b1, b2, b3) {
  return BigInt(b1) + (BigInt(b2) << 16n) + (BigInt(b3) << 32n);
}

export function computePackPayloadHash({ packType, count, bias, baseNonce }) {
  return poseidonMany([VRF_DOMAIN_PACK_PAYLOAD, packType, count, bias, baseNonce]);
}

export function computeForgePayloadHash({ baseNonce, recipes }) {
  const packed = recipes.map((r) => {
    if (Array.isArray(r)) return packForgeRecipe(r[0], r[1], r[2]);
    return packForgeRecipe(r.b1 ?? r[0], r.b2 ?? r[1], r.b3 ?? r[2]);
  });
  return poseidonMany([VRF_DOMAIN_FORGE_PAYLOAD, baseNonce, recipes.length, ...packed]);
}

export function computeVrfInputHash({
  contractAddress,
  chainId,
  player,
  kind,
  commitId,
  commitBlock,
  payloadHash,
}) {
  const kindFelt =
    kind === 'pack' || kind === VRF_KIND_PACK || kind === 'PACK'
      ? VRF_KIND_PACK
      : kind === 'forge' || kind === VRF_KIND_FORGE || kind === 'FORGE'
        ? VRF_KIND_FORGE
        : toFeltBigInt(kind);

  return poseidonMany([
    VRF_DOMAIN_INPUT,
    contractAddress,
    chainId,
    player,
    kindFelt,
    commitId,
    commitBlock,
    payloadHash,
  ]);
}

/**
 * Try-and-increment Stark-curve hash-to-curve with canonical EVEN y-coordinate.
 */
export function hashToCurve(msgHash) {
  const msg = toFeltBigInt(msgHash);
  for (let counter = 0n; counter < 256n; counter += 1n) {
    const x = poseidonMany([VRF_DOMAIN_H2C, msg, counter]);
    const rhs = Fp.add(Fp.add(Fp.pow(x, 3n), Fp.mul(CURVE.a, x)), CURVE.b);
    try {
      const y = Fp.sqrt(rhs);
      const evenY = (y & 1n) === 1n ? Fp.neg(y) : y;
      const point = Point.fromAffine({ x, y: evenY });
      point.assertValidity();
      return { x, y: evenY, point, counter: Number(counter) };
    } catch {
      // Non-residue x-coordinate; advance counter
    }
  }
  throw new Error('H2C failed');
}

function computeDleqChallenge({ msgHash, pkX, pkY, hX, hY, gammaX, gammaY, uX, uY, vX, vY }) {
  return (
    poseidonMany([
      VRF_DOMAIN_DLEQ,
      msgHash,
      pkX,
      pkY,
      hX,
      hY,
      gammaX,
      gammaY,
      uX,
      uY,
      vX,
      vY,
    ]) % STARK_ORDER
  );
}

export function getVrfPublicKey(secretKey) {
  const sk = normalizeSecretKey(secretKey);
  const pk = Point.BASE.multiply(sk).toAffine();
  return {
    x: pk.x,
    y: pk.y,
    xHex: toFeltHex(pk.x),
    yHex: toFeltHex(pk.y),
  };
}

export function proveEcvrf(secretKey, msgHash) {
  const sk = normalizeSecretKey(secretKey);
  const msg = toFeltBigInt(msgHash);
  const pk = Point.BASE.multiply(sk).toAffine();
  const h = hashToCurve(msg);
  const gamma = h.point.multiply(sk).toAffine();

  for (let nonceCounter = 0n; nonceCounter < 1024n; nonceCounter += 1n) {
    const k = poseidonMany([VRF_DOMAIN_NONCE, sk, msg, nonceCounter]) % STARK_ORDER;
    if (k === 0n) continue;

    const u = Point.BASE.multiply(k).toAffine();
    const v = h.point.multiply(k).toAffine();
    const c = computeDleqChallenge({
      msgHash: msg,
      pkX: pk.x,
      pkY: pk.y,
      hX: h.x,
      hY: h.y,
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
      publicKey: {
        x: toFeltHex(pk.x),
        y: toFeltHex(pk.y),
      },
    };
  }

  throw new Error('Failed to generate ECVRF nonce');
}

export function verifyEcvrfProof({ pkX, pkY, msgHash, proof }) {
  try {
    const pkPoint = Point.fromAffine({ x: toFeltBigInt(pkX), y: toFeltBigInt(pkY) });
    pkPoint.assertValidity();

    const gammaX = toFeltBigInt(proof.gamma_x);
    const gammaY = toFeltBigInt(proof.gamma_y);
    const gammaPoint = Point.fromAffine({ x: gammaX, y: gammaY });
    gammaPoint.assertValidity();

    const c = toFeltBigInt(proof.c);
    const s = toFeltBigInt(proof.s);
    if (c < 1n || c >= STARK_ORDER) return { valid: false, reason: 'Invalid VRF challenge' };
    if (s < 1n || s >= STARK_ORDER) return { valid: false, reason: 'Invalid VRF response' };

    const msg = toFeltBigInt(msgHash);
    const h = hashToCurve(msg);

    const uProj = Point.BASE.multiply(s).subtract(pkPoint.multiply(c));
    const vProj = h.point.multiply(s).subtract(gammaPoint.multiply(c));
    if (uProj.is0() || vProj.is0()) return { valid: false, reason: 'Invalid VRF proof' };

    const u = uProj.toAffine();
    const v = vProj.toAffine();

    const expectedC = computeDleqChallenge({
      msgHash: msg,
      pkX: pkPoint.x,
      pkY: pkPoint.y,
      hX: h.x,
      hY: h.y,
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

export async function fetchPendingCommitFromRpc({ rpcUrl, contractAddress, player, kind }) {
  const provider = new RpcProvider({ nodeUrl: rpcUrl });
  const entrypoint =
    kind === 'pack' ? 'get_pending_pack_commit' : 'get_pending_forge_commit';

  let raw;
  try {
    raw = await provider.callContract(
      { contractAddress, entrypoint, calldata: [player] },
      BlockTag.PRE_CONFIRMED
    );
  } catch {
    raw = await provider.callContract(
      { contractAddress, entrypoint, calldata: [player] },
      BlockTag.LATEST
    );
  }

  if (!Array.isArray(raw) || raw.length < 4) {
    return null;
  }

  if (kind === 'pack') {
    const commitId = toFeltBigInt(raw[0]);
    if (commitId === 0n) return null;
    return {
      kind: 'pack',
      commitId: commitId.toString(),
      commitBlock: Number(toFeltBigInt(raw[1])),
      packType: Number(toFeltBigInt(raw[2])),
      count: Number(toFeltBigInt(raw[3])),
      bias: Number(toFeltBigInt(raw[4])),
      baseNonce: Number(toFeltBigInt(raw[5])),
    };
  }

  const commitId = toFeltBigInt(raw[0]);
  if (commitId === 0n) return null;
  const commitBlock = Number(toFeltBigInt(raw[1]));
  const recipeCount = Number(toFeltBigInt(raw[2]));
  const baseNonce = toFeltBigInt(raw[3]).toString();
  const arrLen = Number(toFeltBigInt(raw[4] ?? 0));
  const recipes = [];
  for (let i = 0; i < arrLen; i += 1) {
    const offset = 5 + i * 3;
    recipes.push([
      Number(toFeltBigInt(raw[offset])),
      Number(toFeltBigInt(raw[offset + 1])),
      Number(toFeltBigInt(raw[offset + 2])),
    ]);
  }
  return {
    kind: 'forge',
    commitId: commitId.toString(),
    commitBlock,
    recipeCount,
    baseNonce,
    recipes,
  };
}

export async function handleVrfRevealRequest({
  player,
  kind,
  contractAddress,
  allowedContractAddress,
  rpcUrl,
  chainId = 'SN_SEPOLIA',
  secretKey,
  fetchCommit = fetchPendingCommitFromRpc,
}) {
  if (!secretKey || !String(secretKey).trim()) {
    return {
      status: 503,
      body: { error: 'VRF_SIGNER_PRIVATE_KEY is not configured on the reveal server.' },
    };
  }

  if (!isValidAddressHex(player)) {
    return { status: 400, body: { error: 'Invalid player address.' } };
  }
  if (kind !== 'pack' && kind !== 'forge') {
    return { status: 400, body: { error: 'Invalid commit kind (expected "pack" or "forge").' } };
  }

  const effectiveContract = contractAddress || allowedContractAddress;
  if (!isValidAddressHex(effectiveContract)) {
    return { status: 400, body: { error: 'Invalid contractAddress.' } };
  }
  if (
    allowedContractAddress &&
    isValidAddressHex(allowedContractAddress) &&
    BigInt(effectiveContract) !== BigInt(allowedContractAddress)
  ) {
    return { status: 400, body: { error: 'contractAddress does not match configured deployment.' } };
  }

  let commit;
  try {
    commit = await fetchCommit({
      rpcUrl,
      contractAddress: effectiveContract,
      player,
      kind,
    });
  } catch (err) {
    return {
      status: 502,
      body: {
        error: `Failed to read pending commit from RPC: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  // CRITICAL: refuse to sign if no active commit exists onchain (blocks pre-commit oracle querying).
  if (!commit || toFeltBigInt(commit.commitId) === 0n) {
    return { status: 404, body: { error: 'No pending commit found onchain.' } };
  }

  const payloadHash =
    kind === 'pack'
      ? computePackPayloadHash({
          packType: commit.packType,
          count: commit.count,
          bias: commit.bias,
          baseNonce: commit.baseNonce,
        })
      : computeForgePayloadHash({
          baseNonce: commit.baseNonce,
          recipes: commit.recipes,
        });

  const msgHash = computeVrfInputHash({
    contractAddress: effectiveContract,
    chainId,
    player,
    kind,
    commitId: commit.commitId,
    commitBlock: commit.commitBlock,
    payloadHash,
  });

  const { proof, output, publicKey } = proveEcvrf(secretKey, msgHash);
  return {
    status: 200,
    body: {
      proof,
      output,
      commitId: String(commit.commitId),
      commitBlock: Number(commit.commitBlock),
      msgHash: toFeltHex(msgHash),
      publicKey,
    },
  };
}
