import { type Browser, type Page, expect, test } from "@playwright/test";

/** A separate device: its own storage, so its own shop or card. */
async function device(browser: Browser, hash: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: "http://localhost:5173" });
  const page = await context.newPage();
  await page.goto(`/${hash}`);
  return page;
}

/** What a customer's QR code says, taken from the copy button. */
async function copied(page: Page, button: string): Promise<string> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => document.body.setAttribute("data-copied", text) },
    });
  });
  await page.getByRole("button", { name: button }).click();
  return (await page.locator("body").getAttribute("data-copied")) ?? "";
}

test("the demo settles a coffee between three shops", async ({ page }, info) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo street" }).click();
  await page.getByRole("button", { name: "Set up the demo street" }).click();
  const birch = page.getByRole("article", { name: "Birch & Bean till" });
  await expect(birch).toBeVisible();
  await expect(page.getByLabel("5 of 5 stamps")).toBeVisible();
  await page.screenshot({ path: info.outputPath("before.png"), fullPage: true });

  await birch.getByRole("button", { name: "Claim a coffee" }).click();
  await expect(page.getByText("Birch & Bean receives")).toBeVisible();
  await expect(page.getByText("Alder Coffee pays (3 stamps)")).toBeVisible();
  await expect(page.getByText("Cedar Cafe pays (2 stamps)")).toBeVisible();
  await expect(page.getByLabel("0 of 5 stamps")).toBeVisible();
  await expect(birch.locator(".earned b")).toHaveText("$1.00");
  await page.screenshot({ path: info.outputPath("after.png"), fullPage: true });

  // Nothing sticks out sideways, on a phone too.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a shop and a customer on separate devices", async ({ browser }, info) => {
  const till = await device(browser, "#/open");
  await till.getByRole("button", { name: "Set up this till" }).click();
  await till.getByLabel("Your shop's name").fill("First Cup");
  await till.getByLabel("The street's name").fill("Test Street");
  await till.getByRole("button", { name: "Open the street" }).click();
  await expect(till.getByRole("heading", { name: "First Cup on Test Street" })).toBeVisible();
  await till.getByRole("button", { name: "Deposit", exact: true }).click();
  await expect(till.getByText("Deposited $5.00.")).toBeVisible();

  const phone = await device(browser, new URL(till.url()).hash.replace("till", "card"));
  await expect(phone.getByRole("img", { name: "Your card code" }).locator("svg")).toBeVisible();
  await phone.screenshot({ path: info.outputPath("card.png"), fullPage: true });

  await till.getByLabel("Card code").fill(await copied(phone, "Copy card code"));
  await till.getByLabel("Stamps", { exact: true }).fill("5");
  await till.getByRole("button", { name: "Give stamps" }).click();
  await expect(till.getByText("The card now has 5 stamps.")).toBeVisible();

  await phone.getByRole("button", { name: "Claim at First Cup" }).click();
  await till.getByLabel("Claim code").fill(await copied(phone, "Copy claim code"));
  await till.getByRole("button", { name: "Accept and get paid" }).click();
  await expect(till.getByText("First Cup receives")).toBeVisible();
  await expect(phone.getByText("Served at First Cup. Enjoy!")).toBeVisible();
  await till.screenshot({ path: info.outputPath("till.png"), fullPage: true });
});
