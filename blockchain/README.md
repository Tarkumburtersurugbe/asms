# ASMS Ethereum / EVM Smart Contracts

`ASMSRegistry.sol` anchors cryptographic Keccak-256 evidence hashes for:
- Approved agricultural subsidy programmes (`TYPE_PROGRAMME`)
- Programme budget allocations (`TYPE_ALLOCATION`)
- Pseudonymous beneficiary approval decisions with zero farmer PII (`TYPE_BENEFICIARY_APPROVAL`)
- Distribution batches and append-only correction records (`TYPE_DISTRIBUTION_BATCH`)

## Server Integration

The root Express API compiles `ASMSRegistry.sol` using `solc` + `ethers` v6 (`backend/blockchain.mjs`) and supports:
1. **Live EVM RPC mode**: Set `ASMS_ETH_RPC_URL`, `ASMS_ETH_CONTRACT_ADDRESS`, and `ASMS_ETH_RELAYER_KEY` in the server environment to submit and verify live transactions on Ethereum Sepolia, Polygon Amoy, or any EVM chain.
2. **Offline-resilient Local EVM Ledger**: When no external RPC URL is configured, ASMS computes deterministic `ethers.keccak256` canonical digests and queues transactions in the SQLite blockchain outbox so workflows remain uninterrupted.
