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
    if (res.error) setError(res.error.message ?? "No se pudo responder");
  }
  return (
    <main>
      <Ghost mood="neutral" size={56} label="Navbe Ghost" />
      <h1>¿Dar acceso a tu cuenta?</h1>
      <section>
        <p>Una aplicación pide usar Navbe Ghost en tu nombre: ver tus proyectos, editar simulaciones y correrlas.</p>
        <p>Cliente: <code>{clientId.startsWith("http") ? host(clientId) : clientId}</code></p>
        <p>Volverá a: <code>{host(redirect)}</code></p>
        <p>Permisos: <code>{q.get("scope") ?? ""}</code></p>
        <button className="primary" onClick={() => answer(true)}>Permitir</button>{" "}
        <button onClick={() => answer(false)}>Denegar</button>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

export default function Page() {
  return <Suspense><Consent /></Suspense>;
}
