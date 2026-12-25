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
const CONTRACTS_DIR = path.join(ROOT_DIR, 'contracts');
const MERKLE_PATH = path.join(ROOT_DIR, 'src/data/eligibilityMerkle.json');
const STARKNET_MERKLE_PATH = path.join(ROOT_DIR, 'src/data/starknetEligibilityMerkle.json');
const DEPLOYMENT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/deployment.json');
const ABI_OUTPUT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/abi.json');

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

async function isAccountDeployed(provider, address) {
  try {
    const classHash = await provider.getClassHashAt(address);
    return Boolean(classHash && BigInt(classHash) !== 0n);
  } catch {
    return false;
  }
}

async function main() {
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

  // 2. Build contracts & refresh ABI
  console.log('Building Pure Cairo 2 contracts (scarb --release build)...');
  runCmd('scarb', ['--release', 'build'], CONTRACTS_DIR);

  const sierraPath = path.join(CONTRACTS_DIR, 'target/release/loot_showcase_LootShowcase.contract_class.json');
  const sierra = json.parse(fs.readFileSync(sierraPath, 'utf8'));
  fs.writeFileSync(ABI_OUTPUT_PATH, JSON.stringify(sierra.abi, null, 2) + '\n');
  const computedClassHash = hash.computeContractClassHash(sierra);
  console.log(`Computed Class Hash: ${computedClassHash}`);

  // 3. Declare contract (idempotent if already declared)
  try {
    await provider.getClassByHash(computedClassHash);
    console.log('Contract class already declared on Starknet Sepolia.');
  } catch {
    console.log('Declaring LootShowcase contract class...');
    const declareOut = runCmd(
      'sncast',
      ['--wait', '--account', ACCOUNT_NAME, 'declare', '--url', rpcUrl, '--contract-name', 'LootShowcase'],
      CONTRACTS_DIR
    );
    console.log(declareOut.trim());
  }

  // 4. Resolve VRF public key (derived from server-side VRF_SIGNER_PRIVATE_KEY or explicit public coords)
  let vrfPkX = process.env.VRF_PUBLIC_KEY_X?.trim() || '';
  let vrfPkY = process.env.VRF_PUBLIC_KEY_Y?.trim() || '';
  if (!vrfPkX || !vrfPkY) {
    const vrfSk = process.env.VRF_SIGNER_PRIVATE_KEY?.trim() || '';
    if (!vrfSk) {
      throw new Error(
        'Missing VRF public key. Set VRF_SIGNER_PRIVATE_KEY (or VRF_PUBLIC_KEY_X and VRF_PUBLIC_KEY_Y) in your environment before deploying.\n' +
          'Example key generation: node -e "const { ec } = require(\'starknet\'); console.log(\'0x\' + Buffer.from(ec.starkCurve.utils.randomPrivateKey()).toString(\'hex\'))"'
      );
    }
    const derived = getVrfPublicKey(vrfSk);
    vrfPkX = derived.xHex;
    vrfPkY = derived.yHex;
  }

  // 5. Deploy contract with (owner, season_start_timestamp, evm_root, starknet_root, vrf_pk_x, vrf_pk_y)
  const seasonStartTimestamp = Math.floor(Date.now() / 1000) - 60;
  const merkleRoot = merkle.root;
  const starknetMerkleRoot = snMerkle.root || '0x0';

  console.log(
    `Deploying LootShowcase (seasonStart=${seasonStartTimestamp}, evmRoot=${merkleRoot}, snRoot=${starknetMerkleRoot}, vrfPkX=${vrfPkX})...`
  );
  const deployOut = runCmd(
    'sncast',
    [
      '--wait',
      '--account',
      ACCOUNT_NAME,
      '--json',
      'deploy',
      '--url',
      rpcUrl,
      '--class-hash',
      computedClassHash,
      '--constructor-calldata',
      deployerAddress,
      String(seasonStartTimestamp),
      merkleRoot,
      starknetMerkleRoot,
      vrfPkX,
      vrfPkY,
    ],
    CONTRACTS_DIR
  );

  // Parse last JSON object from sncast --json output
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

  const nextDeployment = {
    ...deployment,
    rpcUrl,
    contractAddress: deployedAddress,
    classHash: computedClassHash,
    seasonStartTimestamp,
    eligibilityMerkleRoot: merkleRoot,
    starknetEligibilityMerkleRoot: starknetMerkleRoot,
    vrfPublicKeyX: vrfPkX,
    vrfPublicKeyY: vrfPkY,
    deployedAt: new Date().toISOString(),
  };

  fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(nextDeployment, null, 2) + '\n');
  console.log('');
  console.log(`LootShowcase deployed to Starknet Sepolia!`);
  console.log(`Contract Address: ${deployedAddress}`);
  console.log(`Voyager:          https://sepolia.voyager.online/contract/${deployedAddress}`);
  console.log(`Saved to:         src/lib/starknet/deployment.json`);
}

main().catch((err) => {
  console.error('Deployment failed:', err?.message || err);
  process.exit(1);
});
