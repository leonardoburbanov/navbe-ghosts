"use client";

import { useState, type FormEvent } from "react";
import { authClient } from "./auth-client";

export function SignIn() {
  const [error, setError] = useState("");
  async function password(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    const pass = String(new FormData(e.currentTarget).get("password") ?? "");
    const signUp = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "signup";
    const res = signUp
      ? await authClient.signUp.email({ email, password: pass, name: email })
      : await authClient.signIn.email({ email, password: pass });
    setError(res.error?.message ?? "");
  }
  async function github() {
    const res = await authClient.signIn.social({ provider: "github", callbackURL: "/" });
    setError(res.error?.message ?? "");
  }
  return (
    <main>
      <h1>Navbe Ghost</h1>
      <section>
        <button className="primary" onClick={github}>Entrar con GitHub</button>
        {process.env.NODE_ENV !== "production" && (
          <form onSubmit={password}>
            <input name="email" type="email" aria-label="Correo" placeholder="correo (solo local)" required />
            <input name="password" type="password" aria-label="Contraseña" placeholder="contraseña" minLength={8} required />
            <button value="signin">Entrar</button>
            <button value="signup">Crear cuenta</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
