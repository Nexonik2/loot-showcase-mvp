// src/lib/starknet/config.ts

import { PaymasterRpc, RpcProvider, type PaymasterOptions } from 'starknet';
import deploymentJson from './deployment.json';

interface DeploymentConfig {
  network: string;
  rpcUrl: string;
  ozAccountClassHash: string;
  deployerAddress: string;
  contractAddress: string;
  classHash: string;
  showcaseNftAddress?: string;
  showcaseNftClassHash?: string;
  svgRendererAddress?: string;
  svgRendererClassHash?: string;
  badgeSwapAddress?: string;
  badgeSwapClassHash?: string;
  seasonStartTimestamp: number;
  eligibilityMerkleRoot: string;
  starknetEligibilityMerkleRoot?: string;
  vrfPublicKeyX?: string;
  vrfPublicKeyY?: string;
  deployedAt: string | null;
}

const deployment = deploymentJson as DeploymentConfig;

const DEFAULT_PAYMASTER_URL = 'https://sepolia.paymaster.avnu.fi';

const envRpcUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_STARKNET_RPC_URL
    ? String(import.meta.env.VITE_STARKNET_RPC_URL).trim()
    : '';

const envContractAddress =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_LOOT_SHOWCASE_ADDRESS
    ? String(import.meta.env.VITE_LOOT_SHOWCASE_ADDRESS).trim()
    : '';

const envShowcaseNftAddress =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SHOWCASE_NFT_ADDRESS
    ? String(import.meta.env.VITE_SHOWCASE_NFT_ADDRESS).trim()
    : '';

const envSvgRendererAddress =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_SVG_RENDERER_ADDRESS
    ? String(import.meta.env.VITE_SVG_RENDERER_ADDRESS).trim()
    : '';

const envBadgeSwapAddress =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_BADGE_SWAP_ADDRESS
    ? String(import.meta.env.VITE_BADGE_SWAP_ADDRESS).trim()
    : '';

const envPaymasterApiKey =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_AVNU_PAYMASTER_API_KEY
    ? String(import.meta.env.VITE_AVNU_PAYMASTER_API_KEY).trim()
    : '';

const envPaymasterUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_AVNU_PAYMASTER_URL
    ? String(import.meta.env.VITE_AVNU_PAYMASTER_URL).trim()
    : '';

const envVrfEndpointUrl =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_VRF_ENDPOINT_URL
    ? String(import.meta.env.VITE_VRF_ENDPOINT_URL).trim()
    : '';

const envVrfPublicKeyX =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_VRF_PUBLIC_KEY_X
    ? String(import.meta.env.VITE_VRF_PUBLIC_KEY_X).trim()
    : '';

const envVrfPublicKeyY =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_VRF_PUBLIC_KEY_Y
    ? String(import.meta.env.VITE_VRF_PUBLIC_KEY_Y).trim()
    : '';

export const STARKNET_CONFIG = {
  network: deployment.network || 'SN_SEPOLIA',
  rpcUrl: envRpcUrl || deployment.rpcUrl || 'https://starknet-sepolia.drpc.org',
  contractAddress: envContractAddress || deployment.contractAddress || '',
  showcaseNftAddress: envShowcaseNftAddress || deployment.showcaseNftAddress || '',
  svgRendererAddress: envSvgRendererAddress || deployment.svgRendererAddress || '',
  badgeSwapAddress: envBadgeSwapAddress || deployment.badgeSwapAddress || '',
  ozAccountClassHash:
    deployment.ozAccountClassHash ||
    '0x05b4b537eaa2399e3aa99c4e2e0208ebd6c71bc1467938cd52c798c601e43564',
  deployerAddress: deployment.deployerAddress || '',
  seasonStartTimestamp: deployment.seasonStartTimestamp || 0,
  eligibilityMerkleRoot: deployment.eligibilityMerkleRoot || '',
  starknetEligibilityMerkleRoot: deployment.starknetEligibilityMerkleRoot || '',
  vrfEndpointUrl: envVrfEndpointUrl || '/api/vrf-reveal',
  vrfPublicKeyX: envVrfPublicKeyX || deployment.vrfPublicKeyX || '',
  vrfPublicKeyY: envVrfPublicKeyY || deployment.vrfPublicKeyY || '',
  paymasterUrl: envPaymasterUrl || DEFAULT_PAYMASTER_URL,
  paymasterApiKey: envPaymasterApiKey,
  LOW_GAS_THRESHOLD_WEI: 150_000_000_000_000_000n,
  STRK_TOKEN_ADDRESS: '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d',
  VOYAGER_BASE_URL: 'https://sepolia.voyager.online',
  SEPOLIA_FAUCET_URL: 'https://starknet-faucet.vercel.app/',
} as const;

let cachedProvider: RpcProvider | null = null;
let cachedPaymaster: PaymasterRpc | null = null;

export function getRpcProvider(): RpcProvider {
  if (!cachedProvider) {
    cachedProvider = new RpcProvider({ nodeUrl: STARKNET_CONFIG.rpcUrl });
  }
  return cachedProvider;
}

export function isPaymasterConfigured(apiKey?: string): boolean {
  return Boolean((apiKey ?? STARKNET_CONFIG.paymasterApiKey).trim());
}

export function buildPaymasterRpcOptions(
  url?: string,
  apiKey?: string
): PaymasterOptions | null {
  const key = (apiKey ?? STARKNET_CONFIG.paymasterApiKey).trim();
  if (!key) return null;
  const nodeUrl = (url ?? STARKNET_CONFIG.paymasterUrl).trim() || DEFAULT_PAYMASTER_URL;
  return {
    nodeUrl,
    headers: {
      'x-paymaster-api-key': key,
    },
  };
}

export function getPaymasterRpc(): PaymasterRpc | null {
  if (!isPaymasterConfigured()) return null;
  if (!cachedPaymaster) {
    const options = buildPaymasterRpcOptions();
    if (!options) return null;
    cachedPaymaster = new PaymasterRpc(options);
  }
  return cachedPaymaster;
}

export function isContractConfigured(): boolean {
  const addr = STARKNET_CONFIG.contractAddress.trim();
  return /^0x[0-9a-fA-F]{1,64}$/.test(addr) && BigInt(addr) !== 0n;
}

export function isBadgeSwapConfigured(): boolean {
  const addr = STARKNET_CONFIG.badgeSwapAddress.trim();
  return /^0x[0-9a-fA-F]{1,64}$/.test(addr) && BigInt(addr) !== 0n;
}
