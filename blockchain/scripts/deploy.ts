import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying ASMSRegistry with account:", deployer.address);

  const initialAdmin = process.env.ASMS_ETH_ADMIN_ADDRESS || deployer.address;
  const Registry = await ethers.getContractFactory("ASMSRegistry");
  const contract = await Registry.deploy(initialAdmin);
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  const network = await ethers.provider.getNetwork();
  console.log(`ASMSRegistry deployed on chain ${network.chainId} at: ${address}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
