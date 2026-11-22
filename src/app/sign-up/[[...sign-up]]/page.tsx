import { SignUp } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthScreen } from "../../_auth/auth-screen";

export const metadata: Metadata = { title: "Create your account" };

const SignUpPage = () => (
  <AuthScreen>
    <Suspense>
      <SignUp />
    </Suspense>
  </AuthScreen>
);

export default SignUpPage;
