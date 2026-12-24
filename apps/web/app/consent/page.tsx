"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { authClient } from "../auth-client";
import { Ghost } from "../ghost";

const host = (u: string) => {
  try { return new URL(u).host || u; } catch { return u; }
};

function Consent() {
  const q = useSearchParams();
  const [error, setError] = useState("");
  const clientId = q.get("client_id") ?? "";
  const redirect = q.get("redirect_uri") ?? "";
  async function answer(accept: boolean) {
    const res = await authClient.oauth2.consent({ accept });
    if (res.error) setError(res.error.message ?? "Could not send your answer");
  }
  return (
    <main>
      <Ghost mood="neutral" size={56} label="Navbe Ghost" />
      <h1>Grant access to your account?</h1>
      <section>
        <p>An application asks to use Navbe Ghost on your behalf: see your projects, edit simulations and run them.</p>
        <p>Client: <code>{clientId.startsWith("http") ? host(clientId) : clientId}</code></p>
        <p>Returns to: <code>{host(redirect)}</code></p>
        <p>Scopes: <code>{q.get("scope") ?? ""}</code></p>
        <button className="primary" onClick={() => answer(true)}>Allow</button>{" "}
        <button onClick={() => answer(false)}>Deny</button>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

export default function Page() {
  return <Suspense><Consent /></Suspense>;
}
