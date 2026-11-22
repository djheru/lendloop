import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { PageHeading } from "@/components/layout/app-header";
import { LoansScreen } from "../_shell/loans-screen";
import { MemberGate } from "../_shell/member";

export const metadata: Metadata = { title: "Incoming requests" };

const IncomingPage = async () => {
  await auth.protect();
  return (
    <MemberGate>
      <LoansScreen
        side="lender"
        heading={
          <PageHeading title="Incoming requests">
            Neighbors who ask for your tools, and the tools that are out.
          </PageHeading>
        }
        sections={{
          open: { title: "Needs your answer", empty: "No one is waiting for an answer from you." },
          active: { title: "Out on loan", empty: "All your tools are home." },
          closed: { title: "Earlier", empty: "Finished loans and closed requests appear here." },
        }}
      />
    </MemberGate>
  );
};

export default IncomingPage;
