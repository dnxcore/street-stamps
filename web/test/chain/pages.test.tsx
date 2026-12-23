/** Clicks through the real pages against the contracts on the local network. */
import { existsSync, readFileSync } from "node:fs";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test } from "vitest";
import { App } from "../../src/App.tsx";
import type { Deployment } from "../../src/lib/network.ts";

const file = "../deployments/local.json";
if (!existsSync(file)) throw new Error("Run `npm run demo -- --no-app` first.");
const deployment = JSON.parse(readFileSync(file, "utf8")) as Deployment;
const slow = { timeout: 60_000 };
let user: UserEvent;

beforeEach(() => {
  localStorage.clear();
  user = userEvent.setup();
});
afterEach(cleanup);

function visit(hash: string) {
  cleanup();
  location.hash = hash;
  render(<App deployment={deployment} />);
}

const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));

async function fill(label: string | RegExp, text: string) {
  const box = screen.getByLabelText(label);
  await user.clear(box);
  await user.type(box, text);
}

test("the demo: one press empties the card and two shops pay the third", async () => {
  visit("#/demo");
  await press("Set up the demo street");
  const birch = within(await screen.findByRole("article", { name: "Birch & Bean till" }, slow));
  expect(screen.getByLabelText("5 of 5 stamps")).toBeTruthy();
  expect(birch.getByText("Earned from other shops").nextSibling?.textContent).toBe("$0.00");

  await user.click(birch.getByRole("button", { name: "Claim a coffee" }));

  await screen.findByText("Birch & Bean receives", undefined, slow);
  const slip = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(slip).toContain("Alder Coffee pays (3 stamps)$0.60");
  expect(slip).toContain("Cedar Cafe pays (2 stamps)$0.40");
  expect(slip).toContain("Birch & Bean receives$1.00");
  expect(screen.getByLabelText("0 of 5 stamps")).toBeTruthy();
  expect(birch.getByText("Earned from other shops").nextSibling?.textContent).toBe("$1.00");
  expect(birch.getByRole("button", { name: "Claim a coffee" })).toHaveProperty("disabled", true);

  // The demo street is still there after a reload.
  visit("#/demo");
  await screen.findByRole("article", { name: "Birch & Bean till" }, slow);
});

test("two shops and a customer, from an empty browser to a served coffee", async () => {
  // First shop: opens a street.
  visit("#/open");
  await press("Set up this till");
  await screen.findByLabelText("The street's name", undefined, slow);
  await fill("Your shop's name", "First Cup");
  await fill("The street's name", "Test Street");
  await press("Open the street");
  await screen.findByRole("heading", { name: "First Cup on Test Street" }, slow);
  const till = location.hash;
  const firstShop = localStorage.getItem("street-stamps.shop") ?? "";

  // A stamp without a deposit is refused, with a reason.
  visit(till.replace("till", "card"));
  await user.click(await screen.findByRole("button", { name: "Copy card code" }, slow));
  const cardCode = await navigator.clipboard.readText();
  expect(cardCode).toMatch(/^stamps-card:[0-9a-f]{64}$/);
  visit(till);
  await screen.findByRole("heading", { name: "Give stamps" }, slow);
  await fill("Card code", cardCode);
  await press("Give stamps");
  await screen.findByText(/free part of the deposit doesn't cover this/, undefined, slow);

  // Deposit, then the same stamp works.
  await press("Deposit");
  await screen.findByText("Deposited $5.00.", undefined, slow);
  await user.clear(screen.getByLabelText("Stamps"));
  await user.type(screen.getByLabelText("Stamps"), "5");
  await press("Give stamps");
  await screen.findByText("Done. The card now has 5 stamps.", undefined, slow);
  await screen.findByText("5 stamps given, 5 still live, 0 rewards served.", undefined, slow);

  // Second shop: needs a vouch before it can join.
  localStorage.removeItem("street-stamps.shop");
  visit(till);
  await press("Set up this till");
  await user.click(await screen.findByRole("button", { name: "Copy your address" }, slow));
  const newcomer = await navigator.clipboard.readText();
  expect(screen.getByRole("button", { name: "Join" })).toHaveProperty("disabled", true);
  const secondShop = localStorage.getItem("street-stamps.shop") ?? "";

  localStorage.setItem("street-stamps.shop", firstShop);
  visit(till);
  await screen.findByLabelText("Vouch for a new shop", undefined, slow);
  await fill("Vouch for a new shop", newcomer);
  await press("Vouch");
  await screen.findByText(/Your vouch is counted/, undefined, slow);

  localStorage.setItem("street-stamps.shop", secondShop);
  visit(till);
  await screen.findByText(/1 of the 1 vouches you need/, undefined, slow);
  await fill("Your shop's name", "Second Cup");
  await press("Join");
  await screen.findByRole("heading", { name: "Second Cup on Test Street" }, slow);

  // The customer claims at the second shop with stamps from the first.
  visit(till.replace("till", "card"));
  await user.click(await screen.findByRole("button", { name: "Claim at Second Cup" }, slow));
  await press("Copy claim code");
  const claimCode = await navigator.clipboard.readText();

  visit(till);
  await screen.findByRole("heading", { name: "Serve a reward" }, slow);
  await fill("Claim code", claimCode);
  await press("Accept and get paid");
  await screen.findByText("Second Cup receives", undefined, slow);
  await waitFor(() => expect(screen.getByText("Earned from other shops").nextSibling?.textContent).toBe("$1.00"), slow);

  // The same code can't be used again.
  await fill("Claim code", claimCode);
  await press("Accept and get paid");
  await screen.findByText(/claim code isn't valid for this shop, or it was already used/, undefined, slow);

  visit(till.replace("till", "card"));
  await screen.findByLabelText("0 of 5 stamps", undefined, slow);
});

test("the page explains itself when nothing is deployed", () => {
  location.hash = "";
  render(<App deployment={null} />);
  expect(screen.getByText("No contract on this network yet")).toBeTruthy();
});
