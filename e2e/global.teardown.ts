import { test as teardown } from "@playwright/test";
import { runInternal } from "./support/operator";
import { ADMIN } from "./support/personas";

/**
 * Runs one time after the tests, also when a test failed. The admin test
 * account has an address that anyone can guess, so it does not keep the
 * admin role after a run.
 *
 * `runInternal` first checks which deployment the Convex CLI would change, so
 * this step writes nothing to a target that the setup would refuse.
 *
 * A run that a person stops by hand does not get here. The account then
 * stays an admin until the next run ends.
 */
teardown("take the admin role away from the test account", () => {
  runInternal("users:setRole", { email: ADMIN.email, role: "user" });
});
