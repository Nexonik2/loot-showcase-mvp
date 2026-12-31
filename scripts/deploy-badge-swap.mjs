#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { RpcProvider, hash, json } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CONTRACTS_DIR = path.join(ROOT_DIR, 'contracts');
const DEPLOYMENT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/deployment.json');
const SWAP_ABI_OUTPUT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/badgeSwapAbi.json');

const STRK_TOKEN_ADDRESS = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const ACCOUNT_NAME = process.env.STARKNET_ACCOUNT || 'loot_deployer';
const FAUCET_URL = 'https://starknet-faucet.vercel.app/';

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
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, 'utf8'));
  const rpcUrl = process.env.STARKNET_RPC_URL || deployment.rpcUrl;
  const deployerAddress = deployment.deployerAddress;
  const lootShowcaseAddress = deployment.contractAddress;

  if (!deployerAddress || !lootShowcaseAddress) {
    throw new Error('Missing deployerAddress or contractAddress in src/lib/starknet/deployment.json');
  }

  const provider = new RpcProvider({ nodeUrl: rpcUrl });
  const strkBalance = await getStrkBalance(provider, deployerAddress);
  const strkFormatted = (Number(strkBalance) / 1e18).toFixed(4);

  console.log(`Network:              ${deployment.network}`);
  console.log(`RPC URL:              ${rpcUrl}`);
  console.log(`Deployer Account:     ${deployerAddress}`);
  console.log(`STRK Balance:         ${strkFormatted} STRK`);
  console.log(`LootShowcase (fixed): ${lootShowcaseAddress}`);

  if (strkBalance === 0n) {
    console.log('');
    console.log('Deployer account has 0 STRK on Starknet Sepolia.');
    console.log(`1. Request testnet STRK from: ${FAUCET_URL}`);
    console.log(`2. Send STRK to: ${deployerAddress}`);
    console.log('3. Re-run: npm run deploy:swap');
    process.exit(1);
  }

  // Verify chain id matches SN_SEPOLIA
  const chainId = await provider.getChainId();
  const chainBody = BigInt(chainId).toString(16);
  const chainName = Buffer.from(
    chainBody.length % 2 ? `0${chainBody}` : chainBody,
    'hex'
  ).toString('latin1');
  if (chainName !== 'SN_SEPOLIA') {
    throw new Error(`Unexpected chain id: ${chainName}`);
  }

  console.log('Building Pure Cairo 2 contracts (scarb --release build)...');
  runCmd('scarb', ['--release', 'build'], CONTRACTS_DIR);

  const swapSierraPath = path.join(
    CONTRACTS_DIR,
    'target/release/loot_showcase_BadgeSwap.contract_class.json'
  );
  const swapArt = await declareIfNeeded(provider, rpcUrl, 'BadgeSwap', swapSierraPath);
  fs.writeFileSync(SWAP_ABI_OUTPUT_PATH, JSON.stringify(swapArt.sierra.abi, null, 2) + '\n');

  const badgeSwapAddress = deployContract(rpcUrl, 'BadgeSwap', swapArt.classHash, [
    lootShowcaseAddress,
  ]);

  // Post-deploy read-only verification
  console.log('Running post-deploy read-only verification...');
  const [gotGame, gotStart, gotEnd, gotMax] = await provider.callContract({
    contractAddress: badgeSwapAddress,
    entrypoint: 'get_config',
    calldata: [],
  });
  if (BigInt(gotGame) !== BigInt(lootShowcaseAddress)) {
    throw new Error(`BadgeSwap.get_config game mismatch: ${gotGame} !== ${lootShowcaseAddress}`);
  }
  const activeRes = await provider.callContract({
    contractAddress: badgeSwapAddress,
    entrypoint: 'get_active_orders',
    calldata: ['0', '10'],
  });
  const activeLen = Number(BigInt(activeRes[0] ?? '0'));
  const totalOrders = Number(BigInt(activeRes[1] ?? '0'));
  console.log(
    `get_config verified: start=${BigInt(gotStart)} end=${BigInt(gotEnd)} maxOpen=${BigInt(gotMax)}`
  );
  console.log(`get_active_orders(0,10) verified: len=${activeLen} total=${totalOrders}`);

  // Preserve all existing 3-contract deployment fields untouched
  const nextDeployment = {
    ...deployment,
    badgeSwapAddress,
    badgeSwapClassHash: swapArt.classHash,
    badgeSwapDeployedAt: new Date().toISOString(),
  };
  fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(nextDeployment, null, 2) + '\n');

  console.log('');
  console.log('Standalone BadgeSwap deployed to Starknet Sepolia!');
  console.log(`BadgeSwap: https://sepolia.voyager.online/contract/${badgeSwapAddress}`);
  console.log(`Saved ABI: src/lib/starknet/badgeSwapAbi.json`);
  console.log(`Updated:   src/lib/starknet/deployment.json`);
}

main().catch((err) => {
  console.error('BadgeSwap deployment failed:', err?.message || err);
  process.exit(1);
});
