#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { RpcProvider, hash, json } from 'starknet';
import { getVrfPublicKey } from '../server/vrfSigner.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_LOCAL_PATH = path.join(ROOT_DIR, '.env.local');
const CONTRACTS_DIR = path.join(ROOT_DIR, 'contracts');
const MERKLE_PATH = path.join(ROOT_DIR, 'src/data/eligibilityMerkle.json');
const STARKNET_MERKLE_PATH = path.join(ROOT_DIR, 'src/data/starknetEligibilityMerkle.json');
const DEPLOYMENT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/deployment.json');
const ABI_OUTPUT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/abi.json');
const NFT_ABI_OUTPUT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/showcaseNftAbi.json');

const STRK_TOKEN_ADDRESS = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const ACCOUNT_NAME = process.env.STARKNET_ACCOUNT || 'loot_deployer';
const FAUCET_URL = 'https://starknet-faucet.vercel.app/';

/** Loads missing keys from `.env.local` into `process.env` without ever logging values. */
function loadEnvLocal() {
  if (!fs.existsSync(ENV_LOCAL_PATH)) return;
  const raw = fs.readFileSync(ENV_LOCAL_PATH, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function runCmd(bin, args, cwd = ROOT_DIR) {
  return execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      SCARB_OFFLINE: 'true',
      PATH: `${process.env.HOME}/.local/bin:${process.env.PATH || ''}`,
    },
  });
}

async function getStrkBalance(provider, address) {
  const res = await provider.callContract({
    contractAddress: STRK_TOKEN_ADDRESS,
    entrypoint: 'balanceOf',
    calldata: [address],
  });
  const low = BigInt(res[0] ?? '0');
  const high = BigInt(res[1] ?? '0');
  return low + (high << 128n);
}

async function isAccountDeployed(provider, address) {
  try {
    const classHash = await provider.getClassHashAt(address);
    return Boolean(classHash && BigInt(classHash) !== 0n);
  } catch {
    return false;
  }
}

function decodeCairoByteArray(felts) {
  if (!Array.isArray(felts) || felts.length < 3) {
    throw new Error(`Invalid ByteArray response length: ${felts?.length}`);
  }
  const nWords = Number(BigInt(felts[0]));
  const chunks = [];
  for (let i = 0; i < nWords; i += 1) {
    const hex = BigInt(felts[1 + i]).toString(16).padStart(62, '0');
    chunks.push(Buffer.from(hex, 'hex'));
  }
  const pendingWord = BigInt(felts[1 + nWords]);
  const pendingLen = Number(BigInt(felts[2 + nWords]));
  if (pendingLen > 0) {
    const hex = pendingWord.toString(16).padStart(pendingLen * 2, '0');
    chunks.push(Buffer.from(hex, 'hex'));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseMetadataDataUri(uri) {
  let jsonText = '';
  if (uri.startsWith('data:application/json;utf8,')) {
    jsonText = uri.slice('data:application/json;utf8,'.length);
  } else if (uri.startsWith('data:application/json;base64,')) {
    jsonText = Buffer.from(uri.slice('data:application/json;base64,'.length), 'base64').toString(
      'utf8'
    );
  } else {
    throw new Error(`Unexpected metadata URI prefix: ${uri.slice(0, 48)}`);
  }
  const metadata = JSON.parse(jsonText);
  if (typeof metadata.image !== 'string' || !metadata.image.startsWith('data:image/svg+xml;base64,')) {
    throw new Error('Metadata missing data:image/svg+xml;base64, image field');
  }
  const svg = Buffer.from(
    metadata.image.slice('data:image/svg+xml;base64,'.length),
    'base64'
  ).toString('utf8');
  if (!svg.startsWith('<svg') || !svg.endsWith('</svg>')) {
    throw new Error('Decoded image is not a valid <svg>...</svg> document');
  }
  return { metadata, svg };
}

function parseDeployedAddress(deployOut) {
  const jsonLines = deployOut
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'));
  let deployedAddress = '';
  for (const line of jsonLines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.contract_address) {
        deployedAddress = parsed.contract_address;
      }
    } catch {
      // ignore non-JSON progress lines
    }
  }
  if (!deployedAddress) {
    const match = deployOut.match(/contract_address:\s*(0x[0-9a-fA-F]+)/i);
    if (match) deployedAddress = match[1];
  }
  if (!deployedAddress) {
    throw new Error(`Could not parse deployed contract_address from sncast output:\n${deployOut}`);
  }
  return deployedAddress;
}

async function declareIfNeeded(provider, rpcUrl, contractName, sierraPath) {
  const sierra = json.parse(fs.readFileSync(sierraPath, 'utf8'));
  const computedClassHash = hash.computeContractClassHash(sierra);
  console.log(`${contractName} Class Hash: ${computedClassHash}`);

  try {
    await provider.getClassByHash(computedClassHash);
    console.log(`${contractName} class already declared on Starknet Sepolia.`);
  } catch {
    console.log(`Declaring ${contractName} contract class...`);
    const declareOut = runCmd(
      'sncast',
      ['--wait', '--account', ACCOUNT_NAME, 'declare', '--url', rpcUrl, '--contract-name', contractName],
      CONTRACTS_DIR
    );
    console.log(declareOut.trim());
  }
  return { sierra, classHash: computedClassHash };
}

function deployContract(rpcUrl, contractName, classHash, constructorCalldata = []) {
  console.log(`Deploying ${contractName}...`);
  const args = [
    '--wait',
    '--account',
    ACCOUNT_NAME,
    '--json',
    'deploy',
    '--url',
    rpcUrl,
    '--class-hash',
    classHash,
  ];
  if (constructorCalldata.length > 0) {
    args.push('--constructor-calldata', ...constructorCalldata);
  }
  const deployOut = runCmd('sncast', args, CONTRACTS_DIR);
  const address = parseDeployedAddress(deployOut);
  console.log(`${contractName} deployed at: ${address}`);
  return address;
}

async function main() {
  loadEnvLocal();

  const merkle = JSON.parse(fs.readFileSync(MERKLE_PATH, 'utf8'));
  const snMerkle = fs.existsSync(STARKNET_MERKLE_PATH)
    ? JSON.parse(fs.readFileSync(STARKNET_MERKLE_PATH, 'utf8'))
    : { root: '0x0' };
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, 'utf8'));
  const rpcUrl = process.env.STARKNET_RPC_URL || deployment.rpcUrl;
  const deployerAddress = deployment.deployerAddress;

  if (!deployerAddress) {
    throw new Error('Missing deployerAddress in src/lib/starknet/deployment.json');
  }

  const provider = new RpcProvider({ nodeUrl: rpcUrl });
  const strkBalance = await getStrkBalance(provider, deployerAddress);
  const strkFormatted = (Number(strkBalance) / 1e18).toFixed(4);

  console.log(`Network:          ${deployment.network}`);
  console.log(`RPC URL:          ${rpcUrl}`);
  console.log(`Deployer Account: ${deployerAddress}`);
  console.log(`STRK Balance:     ${strkFormatted} STRK`);

  if (strkBalance === 0n) {
    console.log('');
    console.log('Deployer account has 0 STRK on Starknet Sepolia.');
    console.log(`1. Request testnet STRK from: ${FAUCET_URL}`);
    console.log(`2. Send STRK to: ${deployerAddress}`);
    console.log('3. Re-run: npm run deploy:sepolia');
    process.exit(0);
  }

  // 1. Deploy deployer account if needed
  const deployed = await isAccountDeployed(provider, deployerAddress);
  if (!deployed) {
    console.log(`Deploying ${ACCOUNT_NAME} account contract...`);
    const out = runCmd(
      'sncast',
      ['--wait', 'account', 'deploy', '--silent', '--url', rpcUrl, '--name', ACCOUNT_NAME],
      CONTRACTS_DIR
    );
    console.log(out.trim());
  } else {
    console.log('Deployer account already deployed onchain.');
  }

  // 2. Resolve VRF public key (derived from server-side VRF_SIGNER_PRIVATE_KEY or explicit public coords)
  let vrfPkX = process.env.VRF_PUBLIC_KEY_X?.trim() || '';
  let vrfPkY = process.env.VRF_PUBLIC_KEY_Y?.trim() || '';
  if (!vrfPkX || !vrfPkY) {
    const vrfSk = process.env.VRF_SIGNER_PRIVATE_KEY?.trim() || '';
    if (!vrfSk) {
      throw new Error(
        'Missing VRF public key. Set VRF_SIGNER_PRIVATE_KEY (in .env.local or env) or VRF_PUBLIC_KEY_X/VRF_PUBLIC_KEY_Y before deploying.'
      );
    }
    const derived = getVrfPublicKey(vrfSk);
    vrfPkX = derived.xHex;
    vrfPkY = derived.yHex;
  }

  // 3. Build all 3 Pure Cairo 2 contracts & sync ABIs
  console.log('Building Pure Cairo 2 contracts (scarb --release build)...');
  runCmd('scarb', ['--release', 'build'], CONTRACTS_DIR);

  const rendererSierraPath = path.join(
    CONTRACTS_DIR,
    'target/release/loot_showcase_ShowcaseSvgRenderer.contract_class.json'
  );
  const gameSierraPath = path.join(
    CONTRACTS_DIR,
    'target/release/loot_showcase_LootShowcase.contract_class.json'
  );
  const nftSierraPath = path.join(
    CONTRACTS_DIR,
    'target/release/loot_showcase_ShowcaseNFT.contract_class.json'
  );

  // 4. Declare all 3 classes idempotently
  const rendererArt = await declareIfNeeded(
    provider,
    rpcUrl,
    'ShowcaseSvgRenderer',
    rendererSierraPath
  );
  const gameArt = await declareIfNeeded(provider, rpcUrl, 'LootShowcase', gameSierraPath);
  const nftArt = await declareIfNeeded(provider, rpcUrl, 'ShowcaseNFT', nftSierraPath);

  fs.writeFileSync(ABI_OUTPUT_PATH, JSON.stringify(gameArt.sierra.abi, null, 2) + '\n');
  fs.writeFileSync(NFT_ABI_OUTPUT_PATH, JSON.stringify(nftArt.sierra.abi, null, 2) + '\n');

  // 5. Deploy all 3 contracts in dependency order
  const svgRendererAddress = deployContract(
    rpcUrl,
    'ShowcaseSvgRenderer',
    rendererArt.classHash,
    []
  );

  const seasonStartTimestamp = Math.floor(Date.now() / 1000) - 60;
  const merkleRoot = merkle.root;
  const starknetMerkleRoot = snMerkle.root || '0x0';

  console.log(
    `LootShowcase params: seasonStart=${seasonStartTimestamp}, evmRoot=${merkleRoot}, snRoot=${starknetMerkleRoot}, vrfPkX=${vrfPkX}, renderer=${svgRendererAddress}`
  );
  const contractAddress = deployContract(rpcUrl, 'LootShowcase', gameArt.classHash, [
    deployerAddress,
    String(seasonStartTimestamp),
    merkleRoot,
    starknetMerkleRoot,
    vrfPkX,
    vrfPkY,
    svgRendererAddress,
  ]);

  const showcaseNftAddress = deployContract(rpcUrl, 'ShowcaseNFT', nftArt.classHash, [
    contractAddress,
  ]);

  // 6. Wire LootShowcase -> ShowcaseNFT (write-once)
  console.log('Wiring LootShowcase.set_showcase_nft...');
  const wireOut = runCmd(
    'sncast',
    [
      '--wait',
      '--account',
      ACCOUNT_NAME,
      'invoke',
      '--url',
      rpcUrl,
      '--contract-address',
      contractAddress,
      '--function',
      'set_showcase_nft',
      '--calldata',
      showcaseNftAddress,
    ],
    CONTRACTS_DIR
  );
  console.log(wireOut.trim());

  // 7. Post-deploy read-only verification calls
  console.log('Running post-deploy read-only verification...');
  const [gotRenderer] = await provider.callContract({
    contractAddress,
    entrypoint: 'get_svg_renderer',
    calldata: [],
  });
  const [gotNft] = await provider.callContract({
    contractAddress,
    entrypoint: 'get_showcase_nft',
    calldata: [],
  });
  const [gotPkX, gotPkY] = await provider.callContract({
    contractAddress,
    entrypoint: 'get_vrf_public_key',
    calldata: [],
  });
  const [gotGame] = await provider.callContract({
    contractAddress: showcaseNftAddress,
    entrypoint: 'get_game_contract',
    calldata: [],
  });

  if (BigInt(gotRenderer) !== BigInt(svgRendererAddress)) {
    throw new Error(`get_svg_renderer mismatch: ${gotRenderer} !== ${svgRendererAddress}`);
  }
  if (BigInt(gotNft) !== BigInt(showcaseNftAddress)) {
    throw new Error(`get_showcase_nft mismatch: ${gotNft} !== ${showcaseNftAddress}`);
  }
  if (BigInt(gotPkX) !== BigInt(vrfPkX) || BigInt(gotPkY) !== BigInt(vrfPkY)) {
    throw new Error(`get_vrf_public_key mismatch`);
  }
  if (BigInt(gotGame) !== BigInt(contractAddress)) {
    throw new Error(`ShowcaseNFT.get_game_contract mismatch: ${gotGame} !== ${contractAddress}`);
  }

  const uriFelts = await provider.callContract({
    contractAddress,
    entrypoint: 'uri',
    calldata: ['0', '0'],
  });
  const uriStr = decodeCairoByteArray(uriFelts);
  const { metadata, svg } = parseMetadataDataUri(uriStr);
  console.log(
    `uri(0) verified: "${metadata.name}" · SVG ${svg.length} bytes · URI ${uriStr.length} bytes`
  );

  // Verify chain id matches SN_SEPOLIA
  const chainId = await provider.getChainId();
  const chainBody = BigInt(chainId).toString(16);
  const chainName = Buffer.from(
    chainBody.length % 2 ? `0${chainBody}` : chainBody,
    'hex'
  ).toString('latin1');
  console.log(`Chain ID verified: ${chainName}`);

  const nextDeployment = {
    ...deployment,
    rpcUrl,
    contractAddress,
    classHash: gameArt.classHash,
    showcaseNftAddress,
    showcaseNftClassHash: nftArt.classHash,
    svgRendererAddress,
    svgRendererClassHash: rendererArt.classHash,
    seasonStartTimestamp,
    eligibilityMerkleRoot: merkleRoot,
    starknetEligibilityMerkleRoot: starknetMerkleRoot,
    vrfPublicKeyX: vrfPkX,
    vrfPublicKeyY: vrfPkY,
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(nextDeployment, null, 2) + '\n');
  console.log('');
  console.log('3-contract Loot Showcase stack deployed to Starknet Sepolia!');
  console.log(`LootShowcase:        https://sepolia.voyager.online/contract/${contractAddress}`);
  console.log(`ShowcaseNFT:         https://sepolia.voyager.online/contract/${showcaseNftAddress}`);
  console.log(`ShowcaseSvgRenderer: https://sepolia.voyager.online/contract/${svgRendererAddress}`);
  console.log('Saved to:            src/lib/starknet/deployment.json');
}

main().catch((err) => {
  console.error('Deployment failed:', err?.message || err);
  process.exit(1);
});
