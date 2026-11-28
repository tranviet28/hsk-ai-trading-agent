import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ContractFactory, JsonRpcProvider, Wallet, formatEther } from 'ethers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_SECRETS = path.resolve(PROJECT_ROOT, '..', '..', '.secrets.local');
const require = createRequire(import.meta.url);
const solc = require('solc');

function loadKey() {
  if (process.env.AGENT_KEY && /^0x[0-9a-fA-F]{64}$/.test(process.env.AGENT_KEY.trim())) {
    return process.env.AGENT_KEY.trim();
  }
  for (const p of [path.join(PROJECT_ROOT, '.env'), WORKSPACE_SECRETS]) {
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, 'utf8');
    const m = raw.match(/^(?:TESTNET_PRIVATE_KEY|AGENT_KEY)=(.+)$/m);
    if (m && /^0x[0-9a-fA-F]{64}$/.test(m[1].trim())) return m[1].trim();
  }
  throw new Error('TESTNET_PRIVATE_KEY or AGENT_KEY not found in .env or .secrets.local');
}

function compileVault() {
  const src = fs.readFileSync(path.join(PROJECT_ROOT, 'contracts', 'HSKAITradingVault.sol'), 'utf8');
  const input = {
    language: 'Solidity',
    sources: { 'HSKAITradingVault.sol': { content: src } },
    settings: { outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors || []).filter((e) => e.severity === 'error');
  if (errors.length > 0) throw new Error(errors.map((e) => e.message).join('\n'));
  return out.contracts['HSKAITradingVault.sol'].HSKAITradingVault;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const rpcUrl = process.env.HSK_RPC || 'https://testnet.hsk.xyz';
  const provider = new JsonRpcProvider(rpcUrl);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== 133) throw new Error(`Expected chainId 133, got ${net.chainId}`);

  const wallet = new Wallet(loadKey(), provider);
  const balance = await provider.getBalance(wallet.address);
  console.log('DEPLOYER:', wallet.address);
  console.log('CHAIN_ID:', Number(net.chainId), 'BALANCE_HSK:', formatEther(balance));

  const compiled = compileVault();
  const factory = new ContractFactory(compiled.abi, compiled.evm.bytecode.object, wallet);

  if (dryRun || balance === 0n) {
    const deployTx = await factory.getDeployTransaction(wallet.address);
    console.log('COMPILED_BYTECODE_BYTES:', compiled.evm.bytecode.object.length / 2);
    console.log('DEPLOY_DATA_PREFIX:', String(deployTx.data).slice(0, 34) + '...');
    if (balance === 0n) {
      console.log('NEEDS_FAUCET: Fund', wallet.address, 'with testnet HSK (Chain ID 133) before live deploy.');
      if (!dryRun) process.exitCode = 2;
    }
    return;
  }

  console.log('Deploying HSKAITradingVault...');
  const vault = await factory.deploy(wallet.address);
  await vault.waitForDeployment();
  const deployHash = vault.deploymentTransaction()?.hash;
  const vaultAddress = await vault.getAddress();
  console.log('CONTRACT_ADDRESS:', vaultAddress);
  console.log('DEPLOY_TX:', deployHash);

  // Submit initial on-chain demo order + signal for end-to-end verification
  const txOrder = await vault.createOrder('0x0000000000000000000000000000000000000000', 1000000000000000000n, 220000000000n, 280000000000n);
  await txOrder.wait();
  const txSignal = await vault.submitSignal('0x0000000000000000000000000000000000000001', 250000000000n);
  await txSignal.wait();
  console.log('ORDER_TX:', txOrder.hash);
  console.log('SIGNAL_TX:', txSignal.hash);
  console.log('EXPLORER_CONTRACT:', `https://testnet-explorer.hsk.xyz/address/${vaultAddress}`);

  fs.writeFileSync(
    path.join(PROJECT_ROOT, 'deployment.local.json'),
    JSON.stringify({ chainId: 133, rpcUrl, deployer: wallet.address, vaultAddress, deployHash, orderTx: txOrder.hash, signalTx: txSignal.hash, deployedAt: new Date().toISOString() }, null, 2),
  );
}

main().catch((e) => { console.error(e); process.exit(1); });
