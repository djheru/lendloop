import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { MemberGate } from "../_shell/member";
import { BrowseScreen } from "./browse-screen";

export const metadata: Metadata = { title: "The board" };

const BrowsePage = async () => {
  await auth.protect();
  return (
    <MemberGate>
      <BrowseScreen />
    </MemberGate>
  );
};

export default BrowsePage;
