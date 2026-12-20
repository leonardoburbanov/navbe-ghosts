import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

function create() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return drizzle(new pg.Pool({ connectionString, max: 5 }), { schema });
}

let instance: ReturnType<typeof create> | undefined;
export const db = () => (instance ??= create());
