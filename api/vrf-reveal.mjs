// api/vrf-reveal.mjs
// Stateless Vercel / Node serverless handler for Stark-curve ECVRF proofs.
// Reads VRF_SIGNER_PRIVATE_KEY from server-side environment ONLY (never VITE_*).

import fs from 'node:fs';
import path from 'node:path';
import { handleVrfRevealRequest } from '../server/vrfSigner.mjs';

let cachedDeployment = null;
function loadDeploymentDefaults() {
  if (cachedDeployment) return cachedDeployment;
  try {
    const depPath = path.resolve(process.cwd(), 'src/lib/starknet/deployment.json');
    cachedDeployment = JSON.parse(fs.readFileSync(depPath, 'utf8'));
  } catch {
    cachedDeployment = {};
  }
  return cachedDeployment;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Invalid JSON request body' }));
    return;
  }

  const deployment = loadDeploymentDefaults();
  const result = await handleVrfRevealRequest({
    player: body?.player,
    kind: body?.kind,
    contractAddress: body?.contractAddress,
    allowedContractAddress:
      process.env.LOOT_SHOWCASE_ADDRESS || deployment.contractAddress || undefined,
    rpcUrl:
      process.env.STARKNET_RPC_URL ||
      deployment.rpcUrl ||
      'https://starknet-sepolia.drpc.org',
    chainId: process.env.STARKNET_CHAIN_ID || deployment.network || 'SN_SEPOLIA',
    secretKey: process.env.VRF_SIGNER_PRIVATE_KEY,
  });

  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(result.body));
}
