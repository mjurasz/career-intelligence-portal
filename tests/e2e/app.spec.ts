import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_USER } from "./global-setup";

async function login(page: Page) {
  await page.goto("/login");
  await page.fill("#email", E2E_USER.email);
  await page.fill("#password", E2E_USER.password);
  await page.click("button[type=submit]");
  await page.waitForURL("**/dashboard");
}

test("unauthenticated users are redirected to login", async ({ page }) => {
  await page.goto("/board");
  await expect(page).toHaveURL(/\/login/);
});

test("board shows labelled demo offers in four columns", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  for (const col of ["new", "pending_review", "accepted", "rejected"]) await expect(page.getByTestId(`column-${col}`)).toBeVisible();
  await expect(page.getByTestId("column-pending_review").getByTestId("job-card")).toHaveCount(2);
  await expect(page.getByTestId("job-card").first().getByText(/^(DEMO DATA|DANE DEMO)$/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Fetch new offers|Pobierz nowe oferty/ })).toBeEnabled();
});

test("rejecting by drag & drop asks for a reason", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const card = page.getByTestId("column-pending_review").getByTestId("job-card").filter({ hasText: "Delivery Manager" });
  const target = page.getByTestId("column-rejected");
  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 80, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 15 });
  await page.mouse.up();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Skills mismatch|Niedopasowanie kompetencji/ }).click();
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/v1/jobs/"));
  await dialog.getByRole("button", { name: /^(Reject|Odrzuć)$/ }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId("column-rejected").getByTestId("job-card").filter({ hasText: "Delivery Manager" })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("column-rejected").getByTestId("job-card").filter({ hasText: "Delivery Manager" })).toBeVisible();
});

test("a rejected card can be dragged back to fix a mistake", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const card = page.getByTestId("column-rejected").getByTestId("job-card").filter({ hasText: "Delivery Manager" });
  const target = page.getByTestId("column-pending_review");
  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 80, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 15 });
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/v1/jobs/"));
  await page.mouse.up();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId("column-pending_review").getByTestId("job-card").filter({ hasText: "Delivery Manager" })).toBeVisible();
});

test("CV comparison: accept all changes, then export PDF", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  await page.getByTestId("column-accepted").getByRole("link", { name: /Program Manager/ }).click();
  await page.getByRole("tab", { name: /CV/ }).click();
  await page.getByRole("link", { name: /v1/ }).click();
  await expect(page.getByTestId("cv-change")).toHaveCount(3);
  await page.getByRole("button", { name: /Accept all|Akceptuj wszystkie/ }).click();
  await expect(page.getByText("IT Project Manager – multi-team banking programmes").first()).toBeVisible();
  await expect(page.getByText(/Blocked by the validator|Zablokowane przez walidator/)).toBeVisible();
  const href = await page.getByRole("link", { name: "PDF" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/pdf");
});

test("answering a gap question updates the skill ledger", async ({ page }) => {
  await login(page);
  await page.goto("/questions");
  const q = page.getByTestId("question-card").filter({ hasText: "SAFe" });
  await q.getByRole("button", { name: /Yes, I have it|Tak, mam to/ }).click();
  await expect(page.getByTestId("question-card").filter({ hasText: "SAFe" })).toHaveCount(0);
  await page.goto("/profile");
  const row = page.getByTestId("skill-row").filter({ hasText: "SAFe" });
  await expect(row.getByRole("combobox")).toHaveValue("confirmed");
});

test("importing an offer from pasted text adds it to the board", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  await page.getByRole("button", { name: /Add offer|Dodaj ofertę/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: /Paste text|Wklej treść/ }).click();
  await dialog.locator("input[name=title]").fill("E2E Test Offer – Scrum Master");
  await dialog.locator("input[name=company]").fill("E2E Company (DEMO)");
  await dialog.locator("textarea[name=text]").fill("DEMO DATA for an automated test. We are looking for a Scrum Master with experience in banking, Jira and stakeholder management. Hybrid work in Warsaw.");
  await dialog.getByRole("button", { name: /^(Add|Dodaj)$/ }).click();
  await expect(dialog.getByText(/Imported|Zaimportowano/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("column-new").getByText("E2E Test Offer – Scrum Master")).toBeVisible();
});

test("marking an accepted offer as applied moves it to the Applied column", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const card = page.getByTestId("column-new").getByTestId("job-card").first();
  const title = (await card.locator("a").first().innerText()).trim();
  await card.locator("a").first().click();
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/v1/jobs/"));
  await page.getByRole("combobox", { name: "Status" }).selectOption("accepted");
  expect((await saved).status()).toBe(200);
  await page.goto("/board");
  const accepted = page.getByTestId("column-accepted").getByTestId("job-card").filter({ hasText: title });
  await expect(accepted).toBeVisible();
  await accepted.getByRole("button", { name: /I applied|Zaaplikowałem/ }).click();
  const applied = page.getByTestId("column-applied").getByTestId("job-card").filter({ hasText: title });
  await expect(applied).toBeVisible();
  await expect(applied.getByText(/Applied|Aplikowano/).first()).toBeVisible();
  await applied.locator("a").first().click();
  await expect(page.getByText(/The ad text is frozen|Treść oferty jest zamrożona/)).toBeVisible();
});

test("bulk selection rejects several offers with one reason", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const column = page.getByTestId("column-pending_review");
  const before = await column.getByTestId("job-card").count();
  expect(before).toBeGreaterThan(0);
  await column.getByRole("checkbox", { name: /Select all|Zaznacz wszystkie/ }).check();
  await page.getByRole("button", { name: /Reject selected|Odrzuć zaznaczone/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Skills mismatch|Niedopasowanie kompetencji/ }).click();
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/jobs/bulk-status"));
  await dialog.getByRole("button", { name: /^(Reject|Odrzuć)$/ }).click();
  const res = await saved;
  expect(res.status()).toBe(200);
  const json = await res.json();
  expect(json.moved ?? json.data?.moved).toBe(before);
  await page.reload();
  await expect(column.getByTestId("job-card")).toHaveCount(0);
});

test("Pracuj.pl bookmark sends the open results page to the portal", async ({ page, context }) => {
  await login(page);
  await page.goto("/sources");
  const bookmark = page.getByTestId("pracuj-bookmarklet");
  await expect(bookmark).toHaveAttribute("href", /^javascript:/);
  await bookmark.click();
  await expect(page.getByRole("button", { name: /Copy bookmark address|Kopiuj adres zakładki/ })).toBeVisible();
  const code = decodeURIComponent((await bookmark.getAttribute("href"))!.slice("javascript:".length));

  // A saved results page stands in for the live site, with the opener policy the live site sends.
  const html = fs.readFileSync("tests/fixtures/html/pracuj-search.html", "utf8");
  await context.route("https://it.pracuj.pl/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", headers: { "Cross-Origin-Opener-Policy": "same-origin" }, body: html }));
  await page.goto("https://it.pracuj.pl/praca/python;kw");
  const opened = context.waitForEvent("page");
  await page.evaluate((c) => void (0, eval)(c), code);
  const portal = await opened;
  await portal.getByRole("button", { name: /^(Import|Importuj)$/ }).click();
  await expect(portal.getByText(/New: [1-9]|Nowe: [1-9]/)).toBeVisible();
  await portal.goto("/board");
  await expect(portal.getByTestId("column-new").getByText("Fullstack Python Software Engineer")).toBeVisible();
});

test("cards can be dragged by their title, several in a row without reloading", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const grab = async (fromCol: string, toCol: string, byTitle: boolean) => {
    const card = page.getByTestId(`column-${fromCol}`).getByTestId("job-card").first();
    const title = (await card.locator("a").first().innerText()).trim();
    const box = (await (byTitle ? card.locator("a").first() : card).boundingBox())!;
    const to = (await page.getByTestId(`column-${toCol}`).boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + (byTitle ? 5 : 60));
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 30, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 15 });
    const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("/api/v1/jobs/"));
    await page.mouse.up();
    expect((await saved).status()).toBe(200);
    await expect(page.getByTestId(`column-${toCol}`).getByText(title)).toBeVisible();
  };
  await grab("new", "pending_review", true);
  await expect(page).toHaveURL(/\/board/); // dropping doesn't open the offer
  await grab("pending_review", "accepted", true);
  await grab("accepted", "new", false);
});

test("selected offers can be sent to AI analysis by hand", async ({ page }) => {
  await login(page);
  await page.goto("/board");
  const column = page.getByTestId("column-new");
  await column.getByRole("checkbox", { name: /Select all|Zaznacz wszystkie/ }).check();
  const sent = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/v1/jobs/analyze-selected"));
  await page.getByRole("button", { name: /Analyse selected|Analizuj zaznaczone/ }).click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByRole("button", { name: /Analyse selected|Analizuj zaznaczone/ })).toHaveCount(0);
});

test("Pracuj.pl bookmark falls back to the same tab when pop-ups are blocked", async ({ page, context }) => {
  await login(page);
  await page.goto("/sources");
  const bookmark = page.getByTestId("pracuj-bookmarklet");
  await expect(bookmark).toHaveAttribute("href", /^javascript:/);
  const code = decodeURIComponent((await bookmark.getAttribute("href"))!.slice("javascript:".length));
  const html = fs.readFileSync("tests/fixtures/html/pracuj-search.html", "utf8");
  await context.route("https://it.pracuj.pl/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto("https://it.pracuj.pl/praca/python;kw");
  await page.evaluate((c) => { window.open = () => null; void (0, eval)(c); }, code);
  await page.waitForURL("**/import/pracuj*");
  await expect(page.getByRole("button", { name: /^(Import|Importuj)$/ })).toBeVisible();
});
