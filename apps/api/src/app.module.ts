import { Body, Controller, Get, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req } from "@nestjs/common";
import { createProject, db, enqueuePing, getPing, listProjects } from "@navbe/core";
import type { Request } from "express";
import { requireUser } from "./session.js";

@Controller("api")
class ApiController {
  @Get("health")
  async health() {
    await db().execute("select 1");
    return { ok: true };
  }

  @Get("orgs/:orgId/projects")
  async projects(@Req() req: Request, @Param("orgId") orgId: string) {
    return listProjects(await requireUser(req), orgId);
  }

  @Post("orgs/:orgId/projects")
  async addProject(@Req() req: Request, @Param("orgId") orgId: string, @Body() body: { name?: unknown }) {
    return createProject(await requireUser(req), orgId, body?.name);
  }

  @Post("queue-ping")
  async ping(@Req() req: Request) {
    return enqueuePing(await requireUser(req));
  }

  @Get("queue-ping/:id")
  async pingStatus(@Req() req: Request, @Param("id", new ParseUUIDPipe()) id: string) {
    const row = await getPing(await requireUser(req), id);
    if (!row) throw new NotFoundException();
    return row;
  }
}

@Module({ controllers: [ApiController] })
export class AppModule {}
