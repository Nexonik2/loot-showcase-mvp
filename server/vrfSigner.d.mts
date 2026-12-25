// server/vrfSigner.d.ts

export interface VrfProof {
  gamma_x: string;
  gamma_y: string;
  c: string;
  s: string;
}

export interface VrfPublicKey {
  x: bigint;
  y: bigint;
  xHex: string;
  yHex: string;
}

export interface VrfRevealResponseBody {
  proof?: VrfProof;
  output?: string;
  commitId?: string;
  commitBlock?: number;
  msgHash?: string;
  publicKey?: { x: string; y: string };
  error?: string;
}

export function handleVrfRevealRequest(params: {
  player: string;
  kind: 'pack' | 'forge' | string;
  contractAddress?: string;
  allowedContractAddress?: string;
  rpcUrl: string;
  chainId?: string;
  secretKey?: string;
}): Promise<{ status: number; body: VrfRevealResponseBody }>;

export function getVrfPublicKey(secretKey: string | bigint): VrfPublicKey;
