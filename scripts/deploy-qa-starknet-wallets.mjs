#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Account, CallData, RpcProvider, cairo, ec, hash } from 'starknet';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEPLOYMENT_PATH = path.join(ROOT_DIR, 'src/lib/starknet/deployment.json');
const QA_INPUT_PATH = path.join(__dirname, 'starknet-eligibility-input.json');
const ACCOUNTS_PATH = path.join(os.homedir(), '.starknet_accounts/starknet_open_zeppelin_accounts.json');

const STRK_TOKEN_ADDRESS = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const ACCOUNT_NAME = process.env.STARKNET_ACCOUNT || 'loot_deployer';
const FUND_AMOUNT_WEI = 250_000_000_000_000_000n; // 0.25 STRK (covers ~0.095 STRK max bounds at 17 Gfri)
const MIN_DEPLOY_WEI = 200_000_000_000_000_000n; // 0.20 STRK

const FIXED_PRIV_SEEDS = [
  '0x0523456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  '0x0623456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  '0x0723456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  '0x0823456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
];

async function getStrkBalance(provider, address) {
  const res = await provider.callContract({
    contractAddress: STRK_TOKEN_ADDRESS,
    entrypoint: 'balanceOf',
    calldata: [address],
  });
  return BigInt(res[0] ?? '0') + (BigInt(res[1] ?? '0') << 128n);
}

async function isDeployed(provider, address) {
  try {
    const ch = await provider.getClassHashAt(address);
    return Boolean(ch && BigInt(ch) !== 0n);
  } catch {
    return false;
  }
}

async function main() {
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, 'utf8'));
  const qaList = JSON.parse(fs.readFileSync(QA_INPUT_PATH, 'utf8'));
  const accountsFile = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, 'utf8'));
  const deployerEntry = accountsFile['alpha-sepolia']?.[ACCOUNT_NAME];
  if (!deployerEntry?.private_key || !deployerEntry?.address) {
    throw new Error(`Could not find ${ACCOUNT_NAME} under alpha-sepolia in ${ACCOUNTS_PATH}`);
  }

  const rpcUrl = process.env.STARKNET_RPC_URL || deployment.rpcUrl;
  const provider = new RpcProvider({ nodeUrl: rpcUrl });
  const ozClassHash = deployment.ozAccountClassHash;
  const deployerAccount = new Account({
    provider,
    address: deployerEntry.address,
    signer: deployerEntry.private_key,
    cairoVersion: '1',
  });

  const deployerBal = await getStrkBalance(provider, deployerEntry.address);
  console.log(`Deployer ${ACCOUNT_NAME}: ${deployerEntry.address}`);
  console.log(`Deployer STRK balance: ${(Number(deployerBal) / 1e18).toFixed(4)} STRK\n`);

  for (let i = 0; i < FIXED_PRIV_SEEDS.length; i += 1) {
    const rawPriv = ec.starkCurve.grindKey(FIXED_PRIV_SEEDS[i]);
    const privateKey = rawPriv.startsWith('0x') ? rawPriv : `0x${rawPriv}`;
    const publicKey = ec.starkCurve.getStarkKey(privateKey);
    const rawAddr = hash.calculateContractAddressFromHash(
      publicKey,
      ozClassHash,
      CallData.compile({ publicKey }),
      0
    );
    const address = '0x' + BigInt(rawAddr).toString(16).padStart(64, '0');
    const label = qaList[i]?.label ?? `SN QA #${i}`;

    const already = await isDeployed(provider, address);
    const bal = await getStrkBalance(provider, address);
    console.log(`[${i}] ${label}: ${address} | deployed=${already} | bal=${(Number(bal) / 1e18).toFixed(4)} STRK`);

    if (already) continue;

    if (bal < MIN_DEPLOY_WEI) {
      const topUp = FUND_AMOUNT_WEI - bal;
      console.log(`  Funding ${(Number(topUp) / 1e18).toFixed(4)} STRK from ${ACCOUNT_NAME}...`);
      const amount = cairo.uint256(topUp);
      const { transaction_hash: fundTx } = await deployerAccount.execute({
        contractAddress: STRK_TOKEN_ADDRESS,
        entrypoint: 'transfer',
        calldata: [address, amount.low.toString(), amount.high.toString()],
      });
      await provider.waitForTransaction(fundTx);
      console.log(`  Funded tx: ${fundTx}`);
      // Wait for RPC state propagation so account validation sees the new STRK balance
      await new Promise((r) => setTimeout(r, 4000));
    }

    console.log(`  Deploying OZ account contract...`);
    const qaAccount = new Account({
      provider,
      address,
      signer: privateKey,
      cairoVersion: '1',
    });
    const { transaction_hash: depTx } = await qaAccount.deployAccount({
      classHash: ozClassHash,
      constructorCalldata: CallData.compile({ publicKey }),
      addressSalt: publicKey,
    });
    await provider.waitForTransaction(depTx);
    console.log(`  Deployed tx: ${depTx}`);
  }

  const finalBal = await getStrkBalance(provider, deployerEntry.address);
  console.log(`\nAll 4 Starknet QA wallets are deployed on Sepolia! Deployer remaining: ${(Number(finalBal) / 1e18).toFixed(4)} STRK`);
}

main().catch((err) => {
  console.error('QA wallet deployment failed:', err?.message || err);
  process.exit(1);
});
