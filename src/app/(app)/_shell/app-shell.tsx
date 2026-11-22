"use client";

import { UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { AppHeader } from "@/components/layout/app-header";
import type { NavItem } from "@/components/layout/app-header";
import { MemberProvider, useMemberState } from "./member";

interface AppShellProps {
  children: ReactNode;
}

const Frame = ({ children }: AppShellProps) => {
  const pathname = usePathname();
  const member = useMemberState();
  const user = member.status === "ready" ? member.user : null;
  const incoming = useQuery(api.loans.listIncoming, user ? {} : "skip");

  const items: NavItem[] = [
    { href: "/browse", label: "The board" },
    { href: "/listings", label: "My listings" },
    { href: "/requests", label: "My requests" },
    {
      href: "/incoming",
      label: "Incoming requests",
      count: incoming?.filter((loan) => loan.status === "requested").length,
    },
    ...(user?.role === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <>
      <AppHeader items={items} currentPath={pathname} account={<UserButton />} />
      <main id="main" className="mx-auto max-w-[76rem] px-5 py-12 sm:px-10 sm:py-16">
        {children}
      </main>
    </>
  );
};

/**
 * The frame of every signed-in page: the header with the navigation, and the
 * page below it. The frame always renders, so it is part of the static shell.
 * Each page waits for the member inside `<MemberGate>`.
 */
export const AppShell = ({ children }: AppShellProps) => (
  <MemberProvider>
    <Frame>{children}</Frame>
  </MemberProvider>
);
