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
  app.getHttpAdapter().getInstance().all("/api/auth/*splat", toNodeHandler(auth()));
  app.use(express.json({ limit: "1mb" }));
  app.useGlobalFilters(new ErrorFilter());
  await app.listen(process.env.PORT ?? 3001);
}
bootstrap();
