import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Deployment, NETWORKS } from "../web/src/lib/network.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export type NetworkName = keyof typeof NETWORKS;

export function networkFromArgs(): NetworkName {
  const name = process.argv[2];
  if (name === "local" || name === "testnet") return name;
  console.error("Say which network: local or testnet.");
  process.exit(1);
}

const pathOf = (network: NetworkName) => join(ROOT, "deployments", `${network}.json`);

export function loadDeployment(network: NetworkName): Deployment | null {
  const path = pathOf(network);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Deployment) : null;
}

export function saveDeployment(network: NetworkName, record: Deployment & Record<string, unknown>): void {
  writeFileSync(pathOf(network), `${JSON.stringify(record, null, 2)}\n`);
}

export function wasm(name: "street_stamps" | "test_dollar"): Uint8Array {
  return new Uint8Array(readFileSync(join(ROOT, "artifacts", `${name}.wasm`)));
}
