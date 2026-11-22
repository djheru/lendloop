import path from "node:path";

/**
 * The three accounts of the end-to-end tests. The `+clerk_test` part marks a
 * Clerk test address: Clerk sends it no email.
 */

export interface Persona {
  key: "lender" | "borrower" | "admin";
  firstName: string;
  lastName: string;
  email: string;
  /** Where Playwright keeps the signed-in browser state of this account. */
  storageState: string;
}

const persona = (key: Persona["key"], firstName: string, lastName: string): Persona => ({
  key,
  firstName,
  lastName,
  email: `lendloop.${key}+clerk_test@example.com`,
  storageState: path.join("playwright", ".clerk", `${key}.json`),
});

export const LENDER = persona("lender", "Lena", "Hart");
export const BORROWER = persona("borrower", "Ben", "Okoro");
export const ADMIN = persona("admin", "Avery", "Stone");

export const PERSONAS = [LENDER, BORROWER, ADMIN] as const;
