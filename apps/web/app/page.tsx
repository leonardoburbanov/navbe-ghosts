"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { call, post } from "./api-client";
import { authClient } from "./auth-client";
import { SignIn } from "./sign-in";

const field = (e: FormEvent<HTMLFormElement>, name: string) => {
  e.preventDefault();
  return String(new FormData(e.currentTarget).get(name) ?? "");
};

export default function Home() {
  const { data: session, isPending } = authClient.useSession();
  if (isPending) return <main><p>Loading…</p></main>;
  return session ? <Dashboard email={session.user.email} /> : <SignIn />;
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
      const created = await post<Project>(`/api/orgs/${orgId}/projects`, { name });
      setProjects((list) => [...list, created]);
      form.reset();
    });
  }

  function testQueue() {
    run(async () => {
      setPing("Sending…");
      const { id } = await post<{ id: string }>("/api/queue-ping");
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const row = await call<{ consumedAt: string | null }>(`/api/queue-ping/${id}`);
        if (row.consumedAt) return setPing("The message went through the queue.");
      }
      setPing("The queue did not answer within 10 seconds.");
    });
  }

  return (
    <main>
      <div className="row">
        <h1>Navbe Ghost</h1>
        <span className="mono">{email}</span>
        <button onClick={() => authClient.signOut()}>Sign out</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <h2>Organization</h2>
        <div className="row">
          {orgs?.map((o) => (
            <button key={o.id} aria-pressed={o.id === orgId} onClick={() => setPicked(o.id)}>{o.name}</button>
          ))}
        </div>
        <form onSubmit={addOrg}>
          <input name="name" aria-label="New organization" placeholder="New organization" required maxLength={80} />
          <button>Create organization</button>
        </form>
      </section>
      {orgId && (
        <section>
          <h2>Projects</h2>
          <ul>{projects.map((p) => <li key={p.id}><Link href={`/p/${p.id}`}>{p.name}</Link></li>)}</ul>
          <form onSubmit={addProject}>
            <input name="name" aria-label="New project" placeholder="New project" required maxLength={80} />
            <button>Create project</button>
          </form>
        </section>
      )}
      <section>
        <h2>Queue</h2>
        <button onClick={testQueue}>Test queue</button>
        {ping && <p className="ok" role="status">{ping}</p>}
      </section>
    </main>
  );
}
