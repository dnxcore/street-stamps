/**
 * One command from a fresh clone: starts a private Stellar network in Docker, puts the
 * contracts on it, and opens the web app. Nothing leaves this computer.
 */
import { spawn, spawnSync } from "node:child_process";
import { Stamps } from "../web/src/lib/stamps.ts";
import { NETWORKS } from "../web/src/lib/network.ts";
import { ROOT, loadDeployment } from "./common.ts";
import { deploy } from "./deploy.ts";

const IMAGE = "stellar/quickstart:latest";
const CONTAINER = "street-stamps-network";

async function healthy(): Promise<boolean> {
  try {
    const reply = await fetch(NETWORKS.local.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
    });
    const body = (await reply.json()) as { result?: { status?: string } };
    const friendbot = await fetch(NETWORKS.local.friendbotUrl);
    // Friendbot answers 400 without an address once it is up, and 502 before that.
    return body.result?.status === "healthy" && friendbot.status < 500;
  } catch {
    return false;
  }
}

function docker(...args: string[]): boolean {
  return spawnSync("docker", args, { stdio: ["ignore", "ignore", "inherit"] }).status === 0;
}

async function startNetwork(): Promise<void> {
  if (await healthy()) return console.log("Using the network already running on port 8000.");
  console.log("Starting a private Stellar network. The first time downloads about 1 GB.");
  const args = ["run", "-d", "--rm", "--name", CONTAINER, "-p", "8000:8000", IMAGE, "--local", "--limits", "testnet"];
  if (!docker(...args)) {
    console.error("Docker didn't start the network. Is Docker running, and is port 8000 free?");
    process.exit(1);
  }
  for (let second = 0; second < 120; second++) {
    if (await healthy()) return;
    await new Promise((done) => setTimeout(done, 1000));
  }
  console.error("The network didn't become ready in two minutes.");
  process.exit(1);
}

async function contractsAreThere(): Promise<boolean> {
  const found = loadDeployment("local");
  if (!found) return false;
  try {
    await new Stamps(found).votes(1, found.testDollar);
    return true;
  } catch {
    return false; // The network was restarted, so the old addresses are gone.
  }
}

await startNetwork();
if (await contractsAreThere()) console.log("The contracts are already there.");
else {
  console.log("Putting the contracts on it.");
  await deploy("local");
}
if (!process.argv.includes("--no-app")) {
  console.log("Opening the web app. Stop it with Ctrl+C.");
  console.log(`To stop the network afterwards: docker stop ${CONTAINER}`);
  const app = spawn("npm", ["run", "dev", "-w", "web"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, VITE_NETWORK: "local" },
  });
  app.on("exit", (code) => process.exit(code ?? 0));
}
