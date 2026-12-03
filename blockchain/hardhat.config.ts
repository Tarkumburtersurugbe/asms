import type { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "dotenv/config";

const relayerKey = process.env.ASMS_ETH_RELAYER_KEY ? [process.env.ASMS_ETH_RELAYER_KEY] : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    sepolia: {
      url: process.env.ASMS_ETH_SEPOLIA_RPC_URL || "https://rpc.sepolia.org",
      chainId: 11155111,
      accounts: relayerKey,
    },
    polygonAmoy: {
      url: process.env.ASMS_POLYGON_AMOY_RPC_URL || "https://rpc-amoy.polygon.technology",
      chainId: 80002,
      accounts: relayerKey,
    },
    polygonMainnet: {
      url: process.env.ASMS_POLYGON_MAINNET_RPC_URL || "https://polygon-rpc.com",
      chainId: 137,
      accounts: relayerKey,
    },
  },
};

export default config;
