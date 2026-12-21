import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { jwt, organization } from "better-auth/plugins";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { db } from "./db.js";
import * as schema from "./schema.js";

export function isAllowedEmail(email: string, list = process.env.ALLOWED_EMAILS ?? "") {
  return list.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}

export const baseUrl = () => process.env.BETTER_AUTH_URL ?? `https://${process.env.VERCEL_URL}`;
export const mcpResource = () => `${baseUrl()}/mcp`;

export function create() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return betterAuth({
    secret,
    baseURL: baseUrl(),
    disabledPaths: ["/token"],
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
    plugins: [
      organization(),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource: mcpResource(),
        scopes: ["openid", "profile", "offline_access", "mcp:tools"],
        // Claude.ai and Claude Code register through CIMD or DCR; the allow-list still gates who can consent.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: ["mcp:tools", "offline_access"],
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  });
}

let instance: ReturnType<typeof create> | undefined;
export const auth = () => (instance ??= create());
