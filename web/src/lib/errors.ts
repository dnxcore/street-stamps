/** What each contract error means to the person at the till. Numbers match `Error` in types.rs. */
const CONTRACT_ERRORS: Record<number, string> = {
  901: "There is no street with that number.",
  902: "That shop isn't a member of this street.",
  903: "That shop is already a member.",
  904: "More than half of the members need to vouch for this shop first.",
  905: "This street has reached its limit of 20 shops.",
  906: "Use a stamp value above zero, 2 to 10 stamps per reward, and 1 to 90 days.",
  907: "Names need 1 to 40 characters.",
  908: "Enter an amount above zero.",
  909: "Give between 1 and 10 stamps at a time.",
  910: "The free part of the deposit doesn't cover this. Money behind live stamps is locked.",
  911: "A card holds at most 30 stamps. Claim a reward first.",
  912: "The card doesn't have enough stamps yet.",
  913: "This claim code has run out of time. Ask the customer for a new one.",
  914: "You have already voted on this shop.",
};

export class StampsError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null,
  ) {
    super(message);
    this.name = "StampsError";
  }
}

/** Turns a failed simulation into words. */
export function explain(raw: string): StampsError {
  const code = Number(/Error\(Contract, #(\d+)\)/.exec(raw)?.[1] ?? 0);
  const ours = CONTRACT_ERRORS[code];
  if (ours) return new StampsError(ours, code);
  // Any other contract error comes from the token, which only refuses for lack of money.
  if (code) return new StampsError("The shop's wallet doesn't hold enough for this.", code);
  if (/Error\(Crypto/.test(raw)) {
    return new StampsError("This claim code isn't valid for this shop, or it was already used.");
  }
  return new StampsError("The network refused this. Nothing was changed.");
}

export function messageOf(error: unknown): string {
  if (error instanceof StampsError) return error.message;
  if (error instanceof TypeError || (error instanceof Error && /fetch|network|ECONN/i.test(error.message))) {
    return "Can't reach the network. Check the connection and try again.";
  }
  return error instanceof Error ? error.message : "Something went wrong.";
}
