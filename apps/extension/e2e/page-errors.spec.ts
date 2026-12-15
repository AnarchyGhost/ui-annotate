import { annotationsFor, clearSession, expect, fixture, injectAndActivate, test } from "./harness";

/** Errors of the page counted in the toolbar badge, attached to a whole-page annotation. */
const app = fixture("vue3");

test("the error badge opens a page annotation with the new errors attached", async ({ context, sw }) => {
  await clearSession(app.url);
  const page = await context.newPage();
  await page.goto(app.url);
  await page.waitForSelector("[data-testid=save]");
  await injectAndActivate(sw, page);
  await page.keyboard.press("Escape");

  await page.evaluate(async () => {
    console.error("Boom from the app", { code: 42 });
    // `accept` keeps the dev server from answering index.html for an unknown path.
    await fetch("/missing.json?token=secret", { headers: { accept: "application/json" } });
    setTimeout(() => {
      throw new TypeError("Uncaught boom");
    });
  });

  const badge = page.getByTestId("ua-errors-badge");
  await expect(badge).toHaveText(/⚠ [3-9]/);
  await expect(badge).toHaveAttribute("title", /2 JS errors · 1 failed request/);
  await badge.click();

  await expect(page.getByTestId("ua-editor-target")).toHaveText("whole page");
  await expect(page.getByTestId("ua-errors-attach")).toBeChecked();
  await page.getByTestId("ua-errors-expand").click();
  await expect(page.getByTestId("ua-errors-list")).toContainText("404 missing.json");
  await page.getByTestId("ua-comment").fill("Fix these errors");
  await page.getByTestId("ua-comment").press("Enter");
  await expect(page.getByTestId("ua-editor")).toBeHidden();

  const [annotation] = await annotationsFor(app.url);
  expect(annotation).toMatchObject({ kind: "page", targets: [], intent: "fix" });
  expect(annotation!.pageErrors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "console", message: 'Boom from the app {"code":42}' }),
      expect.objectContaining({ kind: "request", status: 404, url: `${new URL(app.url).origin}/missing.json` }),
      expect.objectContaining({ kind: "error", message: "TypeError: Uncaught boom" }),
    ]),
  );
  // Attached errors leave the badge; only later ones count.
  await expect(badge).toBeHidden();

  await page.getByTestId("ua-marker-1").click();
  await expect(page.getByTestId("ua-card-errors")).toContainText("Boom from the app");
});

test("errors unchecked in the editor are not attached and stay in the badge", async ({ context, sw }) => {
  await clearSession(app.url);
  const page = await context.newPage();
  await page.goto(app.url);
  await page.waitForSelector("[data-testid=save]");
  await injectAndActivate(sw, page);
  await page.keyboard.press("Escape");
  await page.evaluate(() => console.error("Not attached"));

  await page.getByTestId("ua-errors-badge").click();
  await expect(page.getByTestId("ua-errors-attach")).toBeChecked();
  await page.getByTestId("ua-errors-attach").click();
  await expect(page.getByTestId("ua-errors-attach")).not.toBeChecked();
  await page.getByTestId("ua-comment").fill("The page is slow");
  await page.getByTestId("ua-comment").press("Enter");
  await expect(page.getByTestId("ua-editor")).toBeHidden();

  const [annotation] = await annotationsFor(app.url);
  expect(annotation).toMatchObject({ kind: "page", targets: [], pageErrors: [] });
  await expect(page.getByTestId("ua-errors-badge")).toBeVisible();
});
