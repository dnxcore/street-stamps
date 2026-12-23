/**
 * Puts both contracts on a test network and records their addresses in deployments/.
 *
 * It signs with a throwaway account that it creates and funds from the test faucet. The
 * contracts have no owner and no admin functions, so that key is worth nothing afterwards
 * and is never written down. Set DEPLOYER_SECRET to use your own test account instead.
 */
import { createHash, randomBytes } from "node:crypto";
import { Address, Keypair, Operation } from "@stellar/stellar-sdk";
import { Chain } from "../web/src/lib/chain.ts";
import { NETWORKS } from "../web/src/lib/network.ts";
import { type NetworkName, networkFromArgs, saveDeployment, wasm } from "./common.ts";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest();

async function deployContract(chain: Chain, deployer: Keypair, code: Uint8Array) {
  const upload = await chain.submit(deployer, Operation.uploadContractWasm({ wasm: code }));
  const create = await chain.submit<string>(
    deployer,
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()),
      wasmHash: sha256(code),
      salt: randomBytes(32),
    }),
  );
  return {
    address: create.value,
    wasmHash: sha256(code).toString("hex"),
    uploadTx: upload.hash,
    createTx: create.hash,
  };
}

export async function deploy(name: NetworkName) {
  const settings = NETWORKS[name];
  const chain = new Chain(settings);
  const secret = process.env.DEPLOYER_SECRET;
  const deployer = secret ? Keypair.fromSecret(secret) : Keypair.random();
  await chain.fund(deployer.publicKey());

  const streetStamps = await deployContract(chain, deployer, wasm("street_stamps"));
  const testDollar = await deployContract(chain, deployer, wasm("test_dollar"));
  const record = {
    ...settings,
    streetStamps: streetStamps.address,
    testDollar: testDollar.address,
    deployedAt: new Date().toISOString(),
    deployer: deployer.publicKey(),
    details: { streetStamps, testDollar },
  };
  saveDeployment(name, record);
  return record;
}

if (process.argv[1]?.endsWith("deploy.ts")) {
  const record = await deploy(networkFromArgs());
  console.log(`Street Stamps: ${record.streetStamps}`);
  console.log(`Test dollar:   ${record.testDollar}`);
  console.log(`Saved in deployments/${record.network}.json`);
}
