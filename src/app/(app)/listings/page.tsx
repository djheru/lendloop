import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { MemberGate } from "../_shell/member";
import { ListingsScreen } from "./listings-screen";

export const metadata: Metadata = { title: "My listings" };

const ListingsPage = async () => {
  await auth.protect();
  return (
    <MemberGate>
      <ListingsScreen />
    </MemberGate>
  );
};

export default ListingsPage;
