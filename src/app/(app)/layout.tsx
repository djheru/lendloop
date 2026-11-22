import type { ReactNode } from "react";
import { AppShell } from "./_shell/app-shell";

interface AppLayoutProps {
  children: ReactNode;
}

/**
 * The frame of the signed-in area. It reads nothing from the request, so it
 * is part of the static shell and a navigation between two pages is instant.
 *
 * Access control is not here:
 * - each page calls `auth.protect()` and streams in under `loading.tsx`;
 * - `AppShell` sends a signed-out browser to the sign-in page;
 * - each Convex function checks the caller, and that check guards the data.
 */
const AppLayout = ({ children }: AppLayoutProps) => <AppShell>{children}</AppShell>;

export default AppLayout;
