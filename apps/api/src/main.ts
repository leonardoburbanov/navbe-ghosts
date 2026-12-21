import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { auth } from "@navbe/core";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import { AppModule } from "./app.module.js";
import { ErrorFilter } from "./session.js";

async function bootstrap() {
  // Better Auth reads the raw body, so JSON parsing is mounted after it.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const http = app.getHttpAdapter().getInstance();
  http.all("/api/auth/*splat", toNodeHandler(auth()));
  // OAuth discovery lives at the domain root (RFC 8414 / RFC 9728); the same handler answers it.
  http.all("/.well-known/*splat", toNodeHandler(auth()));
  app.use(express.json({ limit: "1mb" }));
  app.useGlobalFilters(new ErrorFilter());
  await app.listen(process.env.PORT ?? 3001);
}
bootstrap();
