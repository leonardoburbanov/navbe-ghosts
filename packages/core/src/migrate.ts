import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { setupCheckpoints } from "./runner.js";

// Preview deployments share the database for now, so only production builds migrate it.
if (process.env.VERCEL && process.env.VERCEL_ENV !== "production") {
  console.log("skipping migrations outside production");
} else {
  await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await setupCheckpoints();
  console.log("migrations applied");
}
process.exit(0);
