"use client";

import { SignIn } from "../sign-in";

// The OAuth authorize endpoint sends users here; the auth client resumes the flow after sign-in.
export default function Page() {
  return <SignIn />;
}
