import type { Deployment } from "./network.ts";

const files = import.meta.glob<Deployment>("../../../deployments/*.json", { eager: true, import: "default" });
const all = Object.values(files);

/** `npm run demo` asks for the local network. A built site uses testnet. */
const wanted = (import.meta.env.VITE_NETWORK as string | undefined) ?? "testnet";

export const deployment: Deployment | null = all.find((d) => d.network === wanted) ?? null;
