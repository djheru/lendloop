import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { MemberGate } from "../_shell/member";
import { AdminScreen } from "./admin-screen";

export const metadata: Metadata = { title: "Admin" };

/**
 * The page needs a session. The admin role is checked by every Convex
 * function that the screen calls, so a member who opens this URL gets no data.
 */
const AdminPage = async () => {
  await auth.protect();
  return (
    <MemberGate>
      <AdminScreen />
    </MemberGate>
  );
};

export default AdminPage;
