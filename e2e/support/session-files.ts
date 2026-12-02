import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext } from "@playwright/test";

/**
 * Saves the signed-in browser state of a test account.
 *
 * The file holds a session that signs in as that account. With the default
 * modes, every user of the machine can read it. So only the owner can open
 * the folder and read the file.
 */

/** What `context.storageState()` returns: the cookies and the stored data of a signed-in browser. */
export type SessionState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const OWNER_ONLY_FOLDER_MODE = 0o700;
const OWNER_ONLY_FILE_MODE = 0o600;

export const saveSession = (filePath: string, state: SessionState): void => {
  const folder = path.dirname(filePath);

  // A mode in `mkdirSync` and `writeFileSync` applies to a new folder or file
  // only. An earlier run can have left both open, so `chmodSync` sets the mode
  // each time. The folder comes first: after that line, no other user can
  // reach the file, also not in the moment before its own mode is set.
  mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_FOLDER_MODE });
  chmodSync(folder, OWNER_ONLY_FOLDER_MODE);
  writeFileSync(filePath, JSON.stringify(state), { mode: OWNER_ONLY_FILE_MODE });
  chmodSync(filePath, OWNER_ONLY_FILE_MODE);
};
