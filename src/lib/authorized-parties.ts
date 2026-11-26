/**
 * The origins that can use a Clerk session with this app, from the
 * `CLERK_AUTHORIZED_PARTIES` variable: one origin, or several with commas
 * between them.
 *
 * A session token names the origin that asked for it. Clerk shares one
 * session across the subdomains of a domain, so without this list a token
 * that a page on another subdomain asked for is also valid here.
 *
 * An unset variable means "no list", which is correct for local development.
 * A wrong value would sign every member out with no error message. So a value
 * that is not an origin throws when the proxy loads: every request then
 * fails, and the message names the value.
 */
export const parseAuthorizedParties = (raw: string | undefined): string[] | undefined => {
  const parties = (raw ?? "")
    .split(",")
    .map((party) => party.trim())
    .filter((party) => party.length > 0);

  for (const party of parties) {
    if (!URL.canParse(party) || new URL(party).origin !== party) {
      throw new Error(
        `CLERK_AUTHORIZED_PARTIES has the value "${party}", which is not an origin. ` +
          'Write a scheme and a host with no path and no final slash, such as "https://www.example.com".',
      );
    }
  }

  return parties.length > 0 ? parties : undefined;
};
