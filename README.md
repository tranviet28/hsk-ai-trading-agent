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

## Live Testnet Deployment (HashKey Chain Testnet, Chain ID `133`)
- **Contract (`HSKAITradingVault`):** `0x362ae58D8DF287a05b7B17dab4CF95B7925F71FC`
- **Deploy TX:** `0xae7cac1f5c7a803492493771d493a91065fdfe01fcfcf80d681a9c14bd49c83d`
- **`createOrder` TX:** `0x9bc64ce71ed1dd0d1ca405a62531a0f0faec17975319a3f54c9c0848f7601c36`
- **`submitSignal` TX:** `0x7408005077a79cd0994e6befc42f6ee54f5c9e2f6f5e855158c5699eff700157`
- **Explorer:** `https://testnet-explorer.hsk.xyz/address/0x362ae58D8DF287a05b7B17dab4CF95B7925F71FC`
- **Demo Video (50s 720p H.264):** [demo/hsk-ai-trading-demo.mp4](demo/hsk-ai-trading-demo.mp4) (`python demo/build_demo.py`)
