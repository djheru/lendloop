import { SignIn } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthScreen } from "../../_auth/auth-screen";

export const metadata: Metadata = { title: "Sign in" };

const SignInPage = () => (
  <AuthScreen>
    <Suspense>
      <SignIn />
    </Suspense>
  </AuthScreen>
);

export default SignInPage;
