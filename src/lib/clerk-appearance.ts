import type { ClerkProvider } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type Appearance = NonNullable<ComponentProps<typeof ClerkProvider>["appearance"]>;

/** Clerk's sign-in screens and account menu, in the LendLoop palette and typeface. */
export const clerkAppearance = {
  variables: {
    colorPrimary: "#12261f",
    colorPrimaryForeground: "#fbfcf8",
    colorBackground: "#fbfcf8",
    colorForeground: "#12261f",
    colorMutedForeground: "#50625a",
    colorInput: "#ffffff",
    colorInputForeground: "#12261f",
    colorBorder: "#cbd4ca",
    colorDanger: "#b3361f",
    colorRing: "#12261f",
    fontFamily: "var(--font-libre-franklin), 'Helvetica Neue', Arial, sans-serif",
    borderRadius: "3px",
  },
} satisfies Appearance;

type Localization = NonNullable<ComponentProps<typeof ClerkProvider>["localization"]>;

/**
 * The words on Clerk's forms. Clerk's defaults use the application name from
 * the Clerk dashboard, which is "My Application" for a new instance.
 */
export const clerkLocalization = {
  signIn: {
    start: {
      title: "Sign in to LendLoop",
      subtitle: "Lend and borrow tools on your street.",
    },
  },
  signUp: {
    start: {
      title: "Join LendLoop",
      subtitle: "Create an account to lend and borrow tools.",
    },
  },
} satisfies Localization;
