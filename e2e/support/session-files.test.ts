import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveSession } from "./session-files";
import type { SessionState } from "./session-files";

/** Vitest runs this file. Playwright runs only the `*.spec.ts` files. */

const PERMISSION_BITS = 0o777;
const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_FOLDER = 0o700;
/** What a folder and a file get by default: every user of the machine can read them. */
const OPEN_FOLDER = 0o755;
const OPEN_FILE = 0o644;

const STATE: SessionState = {
  cookies: [
    {
      name: "__session",
      value: "not-a-real-session",
      domain: "localhost",
      path: "/",
      expires: -1,
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ],
  origins: [],
};

const modeOf = (target: string): number => statSync(target).mode & PERMISSION_BITS;

describe("saveSession", () => {
  let root: string;
  let folder: string;
  let file: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), "lendloop-sessions-"));
    folder = path.join(root, "playwright", ".clerk");
    file = path.join(folder, "lender.json");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("writes the state as JSON, in a folder that it creates", () => {
    saveSession(file, STATE);

    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(STATE);
  });

  it("lets only the owner read the file", () => {
    saveSession(file, STATE);

    expect(modeOf(file)).toBe(OWNER_ONLY_FILE);
  });

  it("lets only the owner open the folder", () => {
    saveSession(file, STATE);

    expect(modeOf(folder)).toBe(OWNER_ONLY_FOLDER);
  });

  it("closes a folder and a file that an earlier run left open to other users", () => {
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, OPEN_FOLDER);
    writeFileSync(file, JSON.stringify({ cookies: [], origins: [] }));
    chmodSync(file, OPEN_FILE);

    saveSession(file, STATE);

    expect(modeOf(folder)).toBe(OWNER_ONLY_FOLDER);
    expect(modeOf(file)).toBe(OWNER_ONLY_FILE);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(STATE);
  });
});
