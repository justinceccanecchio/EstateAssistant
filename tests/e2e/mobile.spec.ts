import { expect, test } from "@playwright/test";
import { createSale, fixtures, photoTiles, signInDemo, trackConsoleErrors } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signInDemo(page);
});

test("scenario 3: phone user saves a draft, uses batch review with skip/back and full edit, then approves the next item", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saleId = await createSale(page, "Phone Sale");
  const bar = page.getByRole("region", { name: "Item actions" });

  // Save a draft from the phone action bar.
  await page.getByRole("link", { name: "Add item" }).last().click();
  await page.getByLabel("What is it?").fill("vase");
  await page.getByTestId("photo-input").setInputFiles([fixtures[0]]);
  await expect(photoTiles(page)).toHaveCount(1);
  await bar.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Item saved as draft")).toBeVisible();

  for (const label of ["table lamp", "side chair"]) {
    await page.getByLabel("What is it?").fill(label);
    await page.getByTestId("photo-input").setInputFiles([fixtures[1]]);
    await expect(photoTiles(page)).toHaveCount(1);
    await bar.getByRole("button", { name: "Save & next" }).click();
    await expect(page.getByLabel("What is it?")).toHaveValue("");
  }

  await page.goto(`/sales/${saleId}/review`);
  const progress = page.getByTestId("review-progress");
  await expect(progress).toContainText("of 3 to review", { timeout: 20_000 });
  const reviewBar = page.getByRole("region", { name: "Review actions" });
  await expect(reviewBar.getByRole("button", { name: /Prev/ })).toBeVisible();
  await expect(reviewBar.getByRole("link", { name: "Full edit" })).toBeVisible();

  // Edit price, skip, go back: the edit is still there.
  const title = page.locator("#review-title");
  const first = await title.inputValue();
  await page.locator("#review-price").fill("12");
  await reviewBar.getByRole("button", { name: /Skip/ }).click();
  await expect(title).not.toHaveValue(first);
  await reviewBar.getByRole("button", { name: /Prev/ }).click();
  await expect(title).toHaveValue(first);
  await expect(page.locator("#review-price")).toHaveValue("12");

  // Full edit and back restores the position.
  await reviewBar.getByRole("link", { name: "Full edit" }).click();
  await expect(page.locator("#f-title")).toHaveValue(first);
  await page.getByRole("link", { name: "Back to batch review" }).click();
  await expect(title).toHaveValue(first);
  await expect(page.locator("#review-price")).toHaveValue("12");

  // Approve & next requires the same acknowledgement as everywhere else.
  await reviewBar.getByRole("button", { name: "Approve & next" }).click();
  await expect(page.getByText(/Confirm the checks? above to approve/)).toBeVisible();
  await page.locator("#ack-missing_info").check();
  await reviewBar.getByRole("button", { name: "Approve & next" }).click();
  await expect(page.getByTestId("approved-banner")).toContainText("at $12");
  await expect(title).not.toHaveValue(first);
  await expect(progress).toContainText("of 2 to review");

  // Undo reopens the item and returns it to the queue.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(title).toHaveValue(first);
  expect(errors, errors.join("\n")).toEqual([]);
});

test("mobile inventory: list view, no horizontal overflow", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Maple Street Estate Sale/ }).click();
  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.getByRole("list", { name: "Items" }).getByRole("listitem").first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const path of ["/items/new", "/review", "/tags", "/export"]) {
    await page.goto(page.url().split("/sales/")[0] + "/sales/" + page.url().split("/sales/")[1].split(/[/?]/)[0] + path);
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(o, `overflow on ${path}`).toBeLessThanOrEqual(0);
  }
});

test("no content is clipped or pushed off-screen on a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Maple Street Estate Sale/ }).click();
  const sale = new URL(page.url()).pathname;
  const itemHref = await page.getByRole("list", { name: "Items" }).getByRole("link").first().getAttribute("href");
  for (const path of ["/", "/dashboard", "/sales/new", sale, `${sale}/items/new`, itemHref!, `${sale}/review`, `${sale}/tags`, `${sale}/export`, `${sale}/estimate`, `${sale}/sell`, `${sale}/settlement`, `${sale}/import`, "/team", "/billing", "/settings", "/demo", "/pricing", "/demo-company"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const offscreen = await page.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const inScroller = (el: Element) => {
        for (let a = el.parentElement; a; a = a.parentElement) {
          const s = getComputedStyle(a);
          if ((/(auto|scroll)/.test(s.overflowX) && a.scrollWidth > a.clientWidth) || a.classList.contains("tag-page")) return true;
        }
        return false;
      };
      return [...document.querySelectorAll("body *")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && !el.closest(".sr-only") && getComputedStyle(el).visibility !== "hidden" && r.right > W + 1 && !inScroller(el);
        })
        .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)}`)
        .slice(0, 3);
    });
    expect(offscreen, `clipped content on ${path}`).toEqual([]);
  }
});
