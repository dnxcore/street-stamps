/** Where a deployment lives. `scripts/deploy.ts` writes one of these per network. */
export interface Deployment {
  network: string;
  label: string;
  rpcUrl: string;
  friendbotUrl: string;
  passphrase: string;
  /** Base address of a public explorer, or null on a local network. */
  explorer: string | null;
  streetStamps: string;
  testDollar: string;
}

export type NetworkSettings = Omit<Deployment, "streetStamps" | "testDollar">;

/** Test networks only. There is no mainnet entry on purpose. */
export const NETWORKS: Record<"local" | "testnet", NetworkSettings> = {
  local: {
    network: "local",
    label: "Local test network",
    rpcUrl: "http://localhost:8000/rpc",
    friendbotUrl: "http://localhost:8000/friendbot",
    passphrase: "Standalone Network ; February 2017",
    explorer: null,
  },
  testnet: {
    network: "testnet",
    label: "Stellar testnet",
    rpcUrl: "https://soroban-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    passphrase: "Test SDF Network ; September 2015",
    explorer: "https://stellar.expert/explorer/testnet",
  },
};
