import { expect, test } from "@playwright/test";

/**
 * Reads the production site as a visitor with no account does. Each test
 * only loads a public page: no sign-in, no account, no write.
 *
 * The three tests cover the three services that a visitor's browser needs:
 * Next.js on Vercel serves the page, Convex answers the browser, and Clerk
 * shows its sign-in form and guards the member pages.
 */

/** The line above the board, after Convex gave its answer. Before that, it is "Checking the board". */
const BOARD_ANSWERED = /^(\d+ tools are free to borrow|1 tool is free to borrow|Nothing is hanging yet)$/;

/** The address of the connection that the Convex client keeps open: `/api/<version>/sync`. */
const CONVEX_SYNC_PATH = /\/api\/[^/]+\/sync$/;

const OK = 200;
const MEMBER_PAGE = "/browse";

test.describe("the production site, for a visitor with no account", () => {
  test("serves the public page, and Convex answers the server and the browser", async ({ page }) => {
    const scriptErrors: string[] = [];
    page.on("pageerror", (error) => scriptErrors.push(error.message));

    // The server puts the list of tools into the page. This connection shows that the browser gets it too.
    const answerToBrowser = page
      .waitForEvent("websocket", (socket) => CONVEX_SYNC_PATH.test(new URL(socket.url()).pathname))
      .then((socket) => socket.waitForEvent("framereceived"));

    const response = await page.goto("/");
    expect(response?.status()).toBe(OK);

    await expect(page).toHaveTitle(/LendLoop/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Borrow what you need.");

    const board = page.getByRole("region", { name: "On the board today" });
    await expect(board.locator("[aria-live]")).toHaveText(BOARD_ANSWERED);
    await answerToBrowser;

    expect(scriptErrors).toEqual([]);
  });

  test("opens the sign-in form of Clerk from the public page", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("button", { name: "Sign in to lend or borrow" }).click();

    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  });

  test("sends a visitor from a member page to the sign-in form", async ({ page }) => {
    await page.goto(MEMBER_PAGE);

    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  });
});
