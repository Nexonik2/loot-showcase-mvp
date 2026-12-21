// src/lib/starknet/config.ts

import { RpcProvider } from 'starknet';
import deploymentJson from './deployment.json';

interface DeploymentConfig {
  network: string;
  rpcUrl: string;
  ozAccountClassHash: string;
  deployerAddress: string;
  contractAddress: string;
  classHash: string;
  seasonStartTimestamp: number;
  eligibilityMerkleRoot: string;
  deployedAt: string | null;
}

const deployment = deploymentJson as DeploymentConfig;

const envRpcUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_STARKNET_RPC_URL
    ? String(import.meta.env.VITE_STARKNET_RPC_URL)
    : '';

const envContractAddress =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_LOOT_SHOWCASE_ADDRESS
    ? String(import.meta.env.VITE_LOOT_SHOWCASE_ADDRESS)
    : '';

export const STARKNET_CONFIG = {
  network: deployment.network || 'SN_SEPOLIA',
  rpcUrl: envRpcUrl || deployment.rpcUrl || 'https://starknet-sepolia.drpc.org',
  contractAddress: envContractAddress || deployment.contractAddress || '',
  ozAccountClassHash:
    deployment.ozAccountClassHash ||
    '0x05b4b537eaa2399e3aa99c4e2e0208ebd6c71bc1467938cd52c798c601e43564',
  deployerAddress: deployment.deployerAddress || '',
  seasonStartTimestamp: deployment.seasonStartTimestamp || 0,
  eligibilityMerkleRoot: deployment.eligibilityMerkleRoot || '',
  STRK_TOKEN_ADDRESS: '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d',
  VOYAGER_BASE_URL: 'https://sepolia.voyager.online',
  SEPOLIA_FAUCET_URL: 'https://starknet-faucet.vercel.app/',
} as const;

let cachedProvider: RpcProvider | null = null;

export function getRpcProvider(): RpcProvider {
  if (!cachedProvider) {
    cachedProvider = new RpcProvider({ nodeUrl: STARKNET_CONFIG.rpcUrl });
  }
  return cachedProvider;
}

export function isContractConfigured(): boolean {
  const addr = STARKNET_CONFIG.contractAddress.trim();
  return /^0x[0-9a-fA-F]{1,64}$/.test(addr) && BigInt(addr) !== 0n;
}
