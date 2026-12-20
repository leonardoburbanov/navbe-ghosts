// Local only: loads the root .env, then starts `next dev`.
process.loadEnvFile(new URL("../../.env", import.meta.url));
process.argv = [process.argv[0], "next", "dev", "-p", "3000"];
await import("next/dist/bin/next");
