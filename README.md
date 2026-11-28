# HSK AI Trading Vault

Autonomous AI Signal Agent + On-Chain Stop-Loss / Take-Profit Vault built for HashKey Chain Testnet (Chain ID `133`, RPC `https://testnet.hsk.xyz`).

## Components
- **Smart Contract (`contracts/HSKAITradingVault.sol`)**: CEI-hardened Solidity `^0.8.24` vault with `nonReentrant` mutex, rate-limited `submitSignal` (`MIN_SIGNAL_INTERVAL = 5s`), `createOrder`, `cancelOrder`, `triggerOrder`, and bounded `batchTrigger` (max `20` orders).
- **AI Signal Agent (`src/agent.ts`)**: TypeScript off-chain momentum/RSI agent fetching CoinMarketCap / CoinGecko prices, publishing `priceE8` signals, and calling `batchTrigger`.
- **Dashboard (`web/index.html`)**: EIP-1193 browser UI with exact `solc` 4-byte selectors, CoinGecko live price/RSI monitor, and XSS-safe DOM updates.

## Verification
```bash
npm install
npm test
```
`4/4` compile, ABI selector, bytecode, and sentinel/cap checks passing under `solc ^0.8.24`.
