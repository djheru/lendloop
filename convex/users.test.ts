import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { RATE_LIMITS } from "./model/rateLimits";
import { expectAppError, IDENTITIES, listTool, setup, signIn } from "./test.setup";
import type { Member } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

describe("users.ensureCurrent", () => {
  it("rejects a visitor", async () => {
    const t = setup();
    await expectAppError(t.mutation(api.users.ensureCurrent, {}), "UNAUTHENTICATED");
  });

  it("creates a member with the role user on the first sign-in", async () => {
    const t = setup();
    const user = await t.withIdentity(IDENTITIES.ada).mutation(api.users.ensureCurrent, {});

    expect(user).toEqual({
      _id: expect.any(String),
      name: "Ada Lovelace",
      firstName: "Ada",
      role: "user",
      trustedLender: false,
    });
    const row = await t.run((ctx) => ctx.db.get("users", user._id));
    expect(row).toMatchObject({
      email: "ada@example.com",
      listingCount: 0,
      tokenIdentifier: IDENTITIES.ada.tokenIdentifier,
    });
  });

  it("never returns the email address", async () => {
    const t = setup();
    const user = await t.withIdentity(IDENTITIES.ada).mutation(api.users.ensureCurrent, {});
    expect(JSON.stringify(user)).not.toContain("example.com");
  });

  it("returns the same member on the next sign-in and writes nothing", async () => {
    const t = setup();
    const as = t.withIdentity(IDENTITIES.ada);
    const first = await as.mutation(api.users.ensureCurrent, {});
    const second = await as.mutation(api.users.ensureCurrent, {});

    expect(second).toEqual(first);
    expect(await t.run((ctx) => ctx.db.query("users").take(5))).toHaveLength(1);
  });

  it("updates the profile when it changed in Clerk and keeps the role", async () => {
    const t = setup();
    const first = await t.withIdentity(IDENTITIES.ada).mutation(api.users.ensureCurrent, {});
    await t.mutation(internal.users.setRole, { email: "ada@example.com", role: "admin" });

    const renamed = { ...IDENTITIES.ada, name: "Ada King", email: "Ada.King@Example.com" };
    const second = await t.withIdentity(renamed).mutation(api.users.ensureCurrent, {});

    expect(second).toMatchObject({ _id: first._id, name: "Ada King", role: "admin" });
    const row = await t.run((ctx) => ctx.db.get("users", first._id));
    expect(row?.email).toBe("ada.king@example.com");
  });

  it("uses a fixed name, and never the email address, when Clerk has no name", async () => {
    const t = setup();
    const { name: _name, givenName: _givenName, ...nameless } = IDENTITIES.sam;
    const user = await t
      .withIdentity({ ...nameless, email: "sam.carter@example.com" })
      .mutation(api.users.ensureCurrent, {});

    // The local part of an address is most of the address. Other members must not see it.
    expect(user).toMatchObject({ name: "Neighbor", firstName: "Neighbor" });
    expect(JSON.stringify(user)).not.toContain("sam.carter");
  });

  it.each([
    ["a link", "Verify at evil.example"],
    ["a link in another script", "Verify at помощь.рф"],
    ["a sentence", "Your account is locked. Reply now"],
    ["a sentence with hyphens for spaces", "Your-account-is-locked. Reply-now"],
    ["a link in a script that puts marks on letters", "देखें उदाहरण.भारत"],
    ["an address", "sam@evil.example"],
    ["digits and symbols", "Sam <b>123</b>"],
    ["a text that is too long for a first name", "A".repeat(41)],
  ])(
    "does not accept %s as a first name, because first names go into emails to other members",
    async (_label, givenName) => {
      const t = setup();
      const user = await t
        .withIdentity({ ...IDENTITIES.sam, givenName })
        .mutation(api.users.ensureCurrent, {});
      expect(user.firstName).toBe("Sam");
    },
  );

  it("does not take a sentence with hyphens from the full name either", async () => {
    const t = setup();
    // Clerk builds the full name from the first name and the family name. So
    // a first name that Convex refuses is also the first word of the full name.
    const identity = {
      ...IDENTITIES.sam,
      name: "Your-account-is-locked Carter",
      givenName: "Your-account-is-locked",
    };
    const user = await t.withIdentity(identity).mutation(api.users.ensureCurrent, {});
    expect(user.firstName).toBe("Neighbor");
  });

  it("falls back to the fixed name when no part of the Clerk name is usable", async () => {
    const t = setup();
    const identity = {
      ...IDENTITIES.sam,
      name: "Account locked: see evil.example",
      givenName: "https://evil.example",
    };
    const user = await t.withIdentity(identity).mutation(api.users.ensureCurrent, {});
    expect(user).toMatchObject({ name: "Neighbor", firstName: "Neighbor" });
  });

  it("keeps real names with accents, hyphens, apostrophes, and several words", async () => {
    const t = setup();
    const identity = { ...IDENTITIES.sam, name: "  Zoë   O’Neil-Åberg ", givenName: "Zoë" };
    const user = await t.withIdentity(identity).mutation(api.users.ensureCurrent, {});
    expect(user).toMatchObject({ name: "Zoë O’Neil-Åberg", firstName: "Zoë" });
  });

  it.each(["Ana María José", "Jean-Luc Marie", "Zoë O’Neil", "J. R."])(
    "keeps the first name %j, which has three words at most",
    async (givenName) => {
      const t = setup();
      const user = await t
        .withIdentity({ ...IDENTITIES.sam, givenName })
        .mutation(api.users.ensureCurrent, {});
      expect(user.firstName).toBe(givenName);
    },
  );

  it("takes the first word of the name when Clerk has no given name", async () => {
    const t = setup();
    const { givenName: _givenName, ...identity } = IDENTITIES.sam;
    const user = await t.withIdentity(identity).mutation(api.users.ensureCurrent, {});
    expect(user.firstName).toBe("Sam");
  });

  it("rejects a token without an email address", async () => {
    const t = setup();
    const { email: _email, ...identity } = IDENTITIES.sam;
    await expectAppError(
      t.withIdentity(identity).mutation(api.users.ensureCurrent, {}),
      "INVALID_ARGUMENT",
      "email",
    );
  });

  it("rejects an email address that is not verified", async () => {
    const t = setup();
    const identity = { ...IDENTITIES.sam, emailVerified: false };
    await expectAppError(t.withIdentity(identity).mutation(api.users.ensureCurrent, {}), "FORBIDDEN");
  });

  it("rejects a token that does not say whether the email address is verified", async () => {
    const t = setup();
    const { emailVerified: _emailVerified, ...identity } = IDENTITIES.sam;
    await expectAppError(t.withIdentity(identity).mutation(api.users.ensureCurrent, {}), "FORBIDDEN");
  });
});

describe("users.current", () => {
  it("is null for a visitor", async () => {
    const t = setup();
    expect(await t.query(api.users.current, {})).toBeNull();
  });

  it("is null after sign-in until ensureCurrent ran", async () => {
    const t = setup();
    expect(await t.withIdentity(IDENTITIES.ada).query(api.users.current, {})).toBeNull();
  });

  it("returns the member", async () => {
    const t = setup();
    const { as, userId } = await signIn(t, "ada");
    expect(await as.query(api.users.current, {})).toEqual({
      _id: userId,
      name: "Ada Lovelace",
      firstName: "Ada",
      role: "user",
      trustedLender: false,
    });
  });
});

describe("users.setRole", () => {
  it("grants and removes the admin role", async () => {
    const t = setup();
    const { as } = await signIn(t, "ada");

    await t.mutation(internal.users.setRole, { email: " ADA@example.com ", role: "admin" });
    expect((await as.query(api.users.current, {}))?.role).toBe("admin");

    await t.mutation(internal.users.setRole, { email: "ada@example.com", role: "user" });
    expect((await as.query(api.users.current, {}))?.role).toBe("user");
  });

  it("fails for an email address that never signed in", async () => {
    const t = setup();
    await expect(
      t.mutation(internal.users.setRole, { email: "nobody@example.com", role: "admin" }),
    ).rejects.toThrow(/found 0/);
  });

  it("is not part of the public API", () => {
    expect(Object.keys(api.users)).not.toContain("setRole");
  });
});

describe("users.resetRateLimits", () => {
  const useUpListings = async (member: Member) => {
    for (let round = 0; round < RATE_LIMITS.createTool.capacity; round += 1) {
      const toolId = await listTool(member);
      await member.as.mutation(api.tools.remove, { toolId });
    }
  };

  it("gives a member the full allowance back", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    await useUpListings(ada);
    await expectAppError(listTool(ada), "RATE_LIMITED");

    await t.mutation(internal.users.resetRateLimits, { email: " ADA@example.com " });

    await useUpListings(ada);
    await expectAppError(listTool(ada), "RATE_LIMITED");
  });

  it("leaves the other members as they are", async () => {
    const t = setup();
    const ada = await signIn(t, "ada");
    const sam = await signIn(t, "sam");
    await useUpListings(ada);

    await t.mutation(internal.users.resetRateLimits, { email: "sam@example.com" });

    await expectAppError(listTool(ada), "RATE_LIMITED");
    expect(await listTool(sam)).toBeTruthy();
  });

  it("fails for an email address that never signed in", async () => {
    const t = setup();
    await expect(t.mutation(internal.users.resetRateLimits, { email: "nobody@example.com" })).rejects.toThrow(
      /found 0/,
    );
  });

  it("is not part of the public API", () => {
    expect(Object.keys(api.users)).not.toContain("resetRateLimits");
  });
});
