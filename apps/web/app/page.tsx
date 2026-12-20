"use client";

import { organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { useEffect, useState, type FormEvent } from "react";

const authClient = createAuthClient({ plugins: [organizationClient()] });

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message ?? `Error ${res.status}`);
  return body as T;
}

const field = (e: FormEvent<HTMLFormElement>, name: string) => {
  e.preventDefault();
  return String(new FormData(e.currentTarget).get(name) ?? "");
};

export default function Home() {
  const { data: session, isPending } = authClient.useSession();
  if (isPending) return <main><p>Cargando…</p></main>;
  return session ? <Dashboard email={session.user.email} /> : <SignIn />;
}

function SignIn() {
  const [error, setError] = useState("");
  async function password(e: FormEvent<HTMLFormElement>) {
    const email = field(e, "email");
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

type Project = { id: string; name: string };

function Dashboard({ email }: { email: string }) {
  const { data: orgs } = authClient.useListOrganizations();
  const [picked, setPicked] = useState("");
  const orgId = picked || orgs?.[0]?.id || "";
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [ping, setPing] = useState("");

  const run = (task: () => Promise<void>) => {
    setError("");
    task().catch((e: Error) => setError(e.message));
  };

  useEffect(() => {
    setProjects([]);
    if (orgId) run(async () => setProjects(await call(`/api/orgs/${orgId}/projects`)));
  }, [orgId]);

  function addOrg(e: FormEvent<HTMLFormElement>) {
    const name = field(e, "name");
    const form = e.currentTarget;
    run(async () => {
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 6)}`;
      const res = await authClient.organization.create({ name, slug });
      if (res.error) throw new Error(res.error.message);
      setPicked(res.data.id);
      form.reset();
    });
  }

  function addProject(e: FormEvent<HTMLFormElement>) {
    const name = field(e, "name");
    const form = e.currentTarget;
    run(async () => {
      const created = await call<Project>(`/api/orgs/${orgId}/projects`, { method: "POST", body: JSON.stringify({ name }) });
      setProjects((list) => [...list, created]);
      form.reset();
    });
  }

  function testQueue() {
    run(async () => {
      setPing("Enviando…");
      const { id } = await call<{ id: string }>("/api/queue-ping", { method: "POST" });
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const row = await call<{ consumedAt: string | null }>(`/api/queue-ping/${id}`);
        if (row.consumedAt) return setPing("El mensaje pasó por la cola.");
      }
      setPing("La cola no respondió en 10 segundos.");
    });
  }

  return (
    <main>
      <div className="row">
        <h1>Navbe Ghost</h1>
        <span className="mono">{email}</span>
        <button onClick={() => authClient.signOut()}>Salir</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <h2>Organización</h2>
        <div className="row">
          {orgs?.map((o) => (
            <button key={o.id} aria-pressed={o.id === orgId} onClick={() => setPicked(o.id)}>{o.name}</button>
          ))}
        </div>
        <form onSubmit={addOrg}>
          <input name="name" aria-label="Nueva organización" placeholder="Nueva organización" required maxLength={80} />
          <button>Crear organización</button>
        </form>
      </section>
      {orgId && (
        <section>
          <h2>Proyectos</h2>
          <ul>{projects.map((p) => <li key={p.id}>{p.name}</li>)}</ul>
          <form onSubmit={addProject}>
            <input name="name" aria-label="Nuevo proyecto" placeholder="Nuevo proyecto" required maxLength={80} />
            <button>Crear proyecto</button>
          </form>
        </section>
      )}
      <section>
        <h2>Cola</h2>
        <button onClick={testQueue}>Probar cola</button>
        {ping && <p className="ok" role="status">{ping}</p>}
      </section>
    </main>
  );
}
