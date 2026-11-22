import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { PageHeading } from "@/components/layout/app-header";
import { LoansScreen } from "../_shell/loans-screen";
import { MemberGate } from "../_shell/member";

export const metadata: Metadata = { title: "My requests" };

const RequestsPage = async () => {
  await auth.protect();
  return (
    <MemberGate>
      <LoansScreen
        side="borrower"
        heading={
          <PageHeading title="My requests">The tools you asked for and the ones you have now.</PageHeading>
        }
        sections={{
          open: {
            title: "Waiting for an answer",
            empty: "You have no open requests. Find a tool on the board and ask for it.",
          },
          active: { title: "On loan to you", empty: "Nothing is on loan to you." },
          closed: { title: "Earlier", empty: "Finished loans and closed requests appear here." },
        }}
      />
    </MemberGate>
  );
};

export default RequestsPage;
