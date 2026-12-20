// Embedded Postgres for local development. Data lives in .data/.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../packages/core/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");
const { PGLiteSocketServer } = require("@electric-sql/pglite-socket");

mkdirSync(".data", { recursive: true });
const db = await PGlite.create(".data/pg");
const server = new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1", maxConnections: 20 });
await server.start();
console.log("postgres://postgres:postgres@127.0.0.1:5433/postgres");
