#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { RpcProvider } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CONTRACTS_DIR = path.join(ROOT_DIR, 'contracts');
const EVM_MERKLE_PATH = path.join(ROOT_DIR, 'src/data/eligibilityMerkle.json');
const SN_MERKLE_PATH = path.join(ROOT_DIR, 'src/data/starknetEligibilityMerkle.json');
const DEPLOYMENT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/deployment.json');

const STRK_TOKEN_ADDRESS = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const ACCOUNT_NAME = process.env.STARKNET_ACCOUNT || 'loot_deployer';

function parseArgs(argv) {
  let dryRun = false;
  let force = false;
  let lane = 'both';
  let customRoot = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--lane' && argv[i + 1]) {
      lane = argv[i + 1].toLowerCase();
      i += 1;
    } else if (arg === '--root' && argv[i + 1]) {
      customRoot = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!['evm', 'starknet', 'both'].includes(lane)) {
    throw new Error(`Invalid --lane "${lane}". Expected evm, starknet, or both.`);
  }
  if (customRoot && lane === 'both') {
    throw new Error('--root requires --lane evm or --lane starknet.');
  }

  return { dryRun, force, lane, customRoot };
}

function runSncast(args) {
  return execFileSync('sncast', args, {
    cwd: CONTRACTS_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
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

async function getOnchainEvmRoot(provider, contractAddress) {
  const res = await provider.callContract({
    contractAddress,
    entrypoint: 'get_season_info',
    calldata: [],
  });
  return res[3];
}

async function getOnchainStarknetRoot(provider, contractAddress) {
  const res = await provider.callContract({
    contractAddress,
    entrypoint: 'get_starknet_merkle_root',
    calldata: [],
  });
  return res[0];
}

function parseTxHash(output) {
  const lines = output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'));
  for (const line of lines.reverse()) {
    try {
      const parsed = JSON.parse(line);
      if (parsed.transaction_hash) return parsed.transaction_hash;
    } catch {
      // ignore non-JSON progress lines
    }
  }
  const match = output.match(/transaction_hash:\s*(0x[0-9a-fA-F]+)/i);
  return match ? match[1] : null;
}

async function syncLane(laneCfg, ctx) {
  const { provider, rpcUrl, contractAddress, strkBalance, dryRun, force } = ctx;
  const onchainRoot = await laneCfg.readRoot(provider, contractAddress);

  console.log(`\n--- ${laneCfg.label} Lane ---`);
  console.log(`Total Wallets: ${Number(laneCfg.totalWallets ?? 0).toLocaleString()}`);
  console.log(`Onchain Root:  ${onchainRoot}`);
  console.log(`Target Root:   ${laneCfg.targetRoot}`);

  if (BigInt(onchainRoot) === BigInt(laneCfg.targetRoot) && !force) {
    console.log('Already up to date.');
    return false;
  }

  const invokeArgs = [
    '--wait',
    '--account',
    ACCOUNT_NAME,
    '--json',
    'invoke',
    '--url',
    rpcUrl,
    '--contract-address',
    contractAddress,
    '--function',
    laneCfg.setterFn,
    '--calldata',
    laneCfg.targetRoot,
  ];

  if (dryRun) {
    console.log(`[DRY RUN] sncast ${invokeArgs.join(' ')}`);
    return false;
  }

  if (strkBalance === 0n) {
    throw new Error(`Account ${ACCOUNT_NAME} has 0 STRK balance.`);
  }

  console.log(`Submitting ${laneCfg.setterFn}...`);
  const out = runSncast(invokeArgs);
  const txHash = parseTxHash(out);
  if (txHash) {
    console.log(`Tx Hash:       ${txHash}`);
    console.log(`Voyager:       https://sepolia.voyager.online/tx/${txHash}`);
  } else {
    console.log(out.trim());
  }

  const verifiedRoot = await laneCfg.readRoot(provider, contractAddress);
  console.log(`Verified:      ${verifiedRoot}`);
  if (BigInt(verifiedRoot) !== BigInt(laneCfg.targetRoot)) {
    throw new Error(`Post-tx mismatch for ${laneCfg.label}: ${verifiedRoot} != ${laneCfg.targetRoot}`);
  }
  return true;
}

async function main() {
  const { dryRun, force, lane, customRoot } = parseArgs(process.argv.slice(2));
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, 'utf8'));
  const rpcUrl = process.env.STARKNET_RPC_URL || deployment.rpcUrl;
  const contractAddress = deployment.contractAddress;
  const deployerAddress = deployment.deployerAddress;

  if (!contractAddress || BigInt(contractAddress) === 0n) {
    throw new Error('Missing valid contractAddress in src/lib/starknet/deployment.json');
  }

  const provider = new RpcProvider({ nodeUrl: rpcUrl });
  const strkBalance = await getStrkBalance(provider, deployerAddress);

  console.log(`Network:          ${deployment.network}`);
  console.log(`RPC URL:          ${rpcUrl}`);
  console.log(`Contract:         ${contractAddress}`);
  console.log(`Deployer Account: ${ACCOUNT_NAME} (${deployerAddress})`);
  console.log(`STRK Balance:     ${(Number(strkBalance) / 1e18).toFixed(4)} STRK`);

  const lanes = [];
  if (lane === 'evm' || lane === 'both') {
    const evmManifest = JSON.parse(fs.readFileSync(EVM_MERKLE_PATH, 'utf8'));
    lanes.push({
      label: 'EVM',
      deploymentKey: 'eligibilityMerkleRoot',
      setterFn: 'set_eligibility_merkle_root',
      targetRoot: customRoot && lane === 'evm' ? customRoot : evmManifest.root,
      totalWallets: evmManifest.totalWallets,
      readRoot: getOnchainEvmRoot,
    });
  }
  if (lane === 'starknet' || lane === 'both') {
    const snManifest = JSON.parse(fs.readFileSync(SN_MERKLE_PATH, 'utf8'));
    lanes.push({
      label: 'Starknet',
      deploymentKey: 'starknetEligibilityMerkleRoot',
      setterFn: 'set_starknet_eligibility_merkle_root',
      targetRoot: customRoot && lane === 'starknet' ? customRoot : snManifest.root,
      totalWallets: snManifest.totalWallets,
      readRoot: getOnchainStarknetRoot,
    });
  }

  let updatedAny = false;
  const nextDeployment = { ...deployment };
  for (const laneCfg of lanes) {
    const didUpdate = await syncLane(laneCfg, {
      provider,
      rpcUrl,
      contractAddress,
      strkBalance,
      dryRun,
      force,
    });
    if (didUpdate) {
      nextDeployment[laneCfg.deploymentKey] = laneCfg.targetRoot;
      updatedAny = true;
    }
  }

  if (updatedAny) {
    nextDeployment.merkleRootUpdatedAt = new Date().toISOString();
    fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(nextDeployment, null, 2) + '\n');
    console.log(`\nUpdated ${DEPLOYMENT_PATH}`);
  }
}

main().catch((err) => {
  console.error('Root update failed:', err?.message || err);
  process.exit(1);
});
