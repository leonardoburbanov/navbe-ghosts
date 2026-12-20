import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { organization } from "better-auth/plugins";
import { db } from "./db.js";
import * as schema from "./schema.js";

export function isAllowedEmail(email: string, list = process.env.ALLOWED_EMAILS ?? "") {
  return list.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}

function create() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return betterAuth({
    secret,
    baseURL: process.env.BETTER_AUTH_URL ?? `https://${process.env.VERCEL_URL}`,
    database: drizzleAdapter(db(), { provider: "pg", schema }),
    // Password login exists only for local development.
    emailAndPassword: { enabled: process.env.ENABLE_PASSWORD_LOGIN === "1" && !process.env.VERCEL },
    socialProviders: process.env.GITHUB_CLIENT_ID
      ? { github: { clientId: process.env.GITHUB_CLIENT_ID, clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "" } }
      : {},
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!isAllowedEmail(user.email)) throw new APIError("FORBIDDEN", { message: "Correo no autorizado" });
          },
        },
      },
    },
    plugins: [organization()],
  });
}

let instance: ReturnType<typeof create> | undefined;
export const auth = () => (instance ??= create());
