import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { auth } from "./auth.js";
import { db } from "./db.js";
import { createProject, ForbiddenError, InvalidInputError, listProjects } from "./projects.js";
import { enqueuePing, getPing } from "./queue.js";

const PORT = 5499;
let server: PGLiteSocketServer;
let pglite: PGlite;

before(async () => {
  pglite = await PGlite.create();
  server = new PGLiteSocketServer({ db: pglite, port: PORT, host: "127.0.0.1", maxConnections: 20 });
  await server.start();
  Object.assign(process.env, {
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: "http://localhost:3000",
    ENABLE_PASSWORD_LOGIN: "1",
    ALLOWED_EMAILS: "ana@example.test,beto@example.test",
  });
  delete process.env.VERCEL;
  await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
});

after(async () => {
  await db().$client.end();
  await server.stop();
  await pglite.close();
});

async function signUp(email: string) {
  const { headers, response } = await auth().api.signUpEmail({
    body: { email, name: email, password: "local-test-password" },
    returnHeaders: true,
  });
  const cookie = headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const org = await auth().api.createOrganization({
    body: { name: email, slug: email.split("@")[0]! },
    headers: new Headers({ cookie }),
  });
  return { userId: response.user.id, orgId: org!.id };
}

test("only allowed emails can sign up", async () => {
  await assert.rejects(signUp("intruso@example.test"), /not allowed/);
});

test("projects are isolated between organizations", async () => {
  const ana = await signUp("ana@example.test");
  const beto = await signUp("beto@example.test");
  await createProject(ana.userId, ana.orgId, "Ventas");

  assert.equal((await listProjects(ana.userId, ana.orgId)).length, 1);
  await assert.rejects(listProjects(beto.userId, ana.orgId), ForbiddenError);
  await assert.rejects(createProject(beto.userId, ana.orgId, "Robo"), ForbiddenError);
  await assert.rejects(createProject(ana.userId, ana.orgId, "Ventas"), InvalidInputError);
  await assert.rejects(createProject(ana.userId, ana.orgId, "  "), InvalidInputError);

  const ping = await enqueuePing(ana.userId);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok((await getPing(ana.userId, ping.id))?.consumedAt);
  assert.equal(await getPing(beto.userId, ping.id), undefined);
});
