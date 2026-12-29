import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Paste and copy use the Markdown code, which loads after the editor. Importing
 * the package the app imports waits until the app's own copy has run.
 */
export async function markdownLoaded(page: Page) {
  const address = await page.waitForFunction(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .find((name) => name.includes("notes-core/src/markdown.ts"))
      ?.replace("markdown.ts", "index.ts"),
  );
  await page.evaluate(
    async (url) => void (await import(/* @vite-ignore */ url!)),
    await address.jsonValue(),
  );
}

/** Wait until an element has finished sliding into place. */
export async function settled(element: Locator) {
  await expect(element).toBeVisible();
  await element.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );
}
