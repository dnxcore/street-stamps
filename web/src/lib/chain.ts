import {
  BASE_FEE,
  Account,
  Contract,
  Keypair,
  type Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { StampsError, explain } from "./errors.ts";
import type { NetworkSettings } from "./network.ts";

export interface Sent<T> {
  hash: string;
  value: T;
}

/** Reads from and writes to contracts. Knows nothing about stamps. */
export class Chain {
  readonly server: rpc.Server;

  constructor(readonly settings: NetworkSettings) {
    const allowHttp = settings.rpcUrl.startsWith("http://localhost");
    this.server = new rpc.Server(settings.rpcUrl, { allowHttp });
  }

  /** Creates a test account with free test XLM for fees. */
  async fund(address: string): Promise<void> {
    const url = `${this.settings.friendbotUrl}?addr=${encodeURIComponent(address)}`;
    for (let attempt = 1; ; attempt++) {
      const reply = await fetch(url);
      if (reply.ok) return;
      const body = await reply.text();
      if (/already|exists|op_already/i.test(body)) return;
      if (attempt === 4) throw new StampsError("The test network's faucet didn't answer. Try again in a minute.");
      await new Promise((done) => setTimeout(done, 1500 * attempt));
    }
  }

  /** Calls a read-only function. Needs no account and costs nothing. */
  async read<T>(contract: string, method: string, args: xdr.ScVal[]): Promise<T> {
    const nobody = new Account(Keypair.random().publicKey(), "0");
    const tx = this.build(nobody, new Contract(contract).call(method, ...args));
    const result = await this.simulate(tx);
    if (rpc.Api.isSimulationError(result)) throw explain(result.error);
    if (!result.result) throw new StampsError("The network sent no answer.");
    return scValToNative(result.result.retval) as T;
  }

  /** Sends a contract call signed by `signer`, and waits until it is final. */
  async write<T>(signer: Keypair, contract: string, method: string, args: xdr.ScVal[]): Promise<Sent<T>> {
    return this.submit<T>(signer, new Contract(contract).call(method, ...args));
  }

  /**
   * Two shops can touch the same card in the same few seconds. The slower one then fails
   * without changing anything, because it was prepared against older data. Preparing it again
   * either succeeds or finds the real reason, so a failed transaction gets two more tries.
   */
  async submit<T>(signer: Keypair, operation: xdr.Operation): Promise<Sent<T>> {
    for (let attempt = 1; ; attempt++) {
      const sent = await this.trySubmit<T>(signer, operation);
      if (sent) return sent;
      if (attempt === 3) throw new StampsError("The network is busy. Nothing was changed. Try again.");
    }
  }

  /** Returns null if the transaction reached the ledger and failed there. */
  private async trySubmit<T>(signer: Keypair, operation: xdr.Operation): Promise<Sent<T> | null> {
    const account = await this.server.getAccount(signer.publicKey());
    const draft = this.build(account, operation);
    const simulated = await this.simulate(draft);
    if (rpc.Api.isSimulationError(simulated)) throw explain(simulated.error);

    const tx = rpc.assembleTransaction(draft, simulated).build();
    tx.sign(signer);
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new StampsError("The network refused this. Nothing was changed. Try again.");
    }
    const done = await this.server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 750 });
    if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      throw new StampsError("The network is slow. Reload to see whether this went through.");
    }
    if (done.status === rpc.Api.GetTransactionStatus.FAILED) return null;
    const value = done.returnValue ? (scValToNative(done.returnValue) as T) : (undefined as T);
    return { hash: sent.hash, value };
  }

  /** A busy server answers "retry later", so wait a little and ask again. */
  private async simulate(tx: Transaction) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.server.simulateTransaction(tx);
      } catch (problem) {
        const busy = /retry later/i.test((problem as { message?: string } | null)?.message ?? "");
        if (!busy) throw problem;
        if (attempt === 5) throw new StampsError("The network is busy. Nothing was changed. Try again.");
        await new Promise((done) => setTimeout(done, 500 * attempt));
      }
    }
  }

  private build(source: Account, operation: xdr.Operation) {
    return new TransactionBuilder(source, {
      fee: (Number(BASE_FEE) * 100).toString(),
      networkPassphrase: this.settings.passphrase,
    })
      .addOperation(operation)
      .setTimeout(60)
      .build();
  }
}
