import { Body, Controller, Delete, Get, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req } from "@nestjs/common";
import {
  cancelBatch, cancelRun, createProject, db, deleteSchedule, listSchedules, runScheduleNow, saveSchedule, deleteSimulation, getBatch, startBatch, enqueuePing, getAgent, getPing, getRun, listEnvironments, listProjects, listRuns,
  listSimulations, saveAgent, saveEnvironment, saveSimulation, seedDemo, startRun, testAgent,
} from "@navbe/core";
import type { Request } from "express";
import { requireUser } from "./session.js";

const uuid = new ParseUUIDPipe();
type Json = Record<string, unknown>;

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

  @Get("projects/:pid/environments")
  async environments(@Req() req: Request, @Param("pid", uuid) pid: string) {
    return listEnvironments(await requireUser(req), pid);
  }

  @Post("projects/:pid/environments")
  async addEnvironment(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return saveEnvironment(await requireUser(req), pid, body ?? {});
  }

  @Get("projects/:pid/agent")
  async agent(@Req() req: Request, @Param("pid", uuid) pid: string) {
    return (await getAgent(await requireUser(req), pid)) ?? {};
  }

  @Put("projects/:pid/agent")
  async putAgent(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return saveAgent(await requireUser(req), pid, body ?? {});
  }

  @Post("projects/:pid/agent/test")
  async test(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return testAgent(await requireUser(req), pid, body ?? {});
  }

  @Get("projects/:pid/simulations")
  async simulations(@Req() req: Request, @Param("pid", uuid) pid: string) {
    return listSimulations(await requireUser(req), pid);
  }

  @Post("projects/:pid/simulations")
  async addSimulation(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return saveSimulation(await requireUser(req), pid, body ?? {});
  }

  @Post("projects/:pid/seed-demo")
  async demo(@Req() req: Request, @Param("pid", uuid) pid: string) {
    await seedDemo(await requireUser(req), pid);
    return { ok: true };
  }

  @Get("projects/:pid/runs")
  async runs(@Req() req: Request, @Param("pid", uuid) pid: string) {
    return listRuns(await requireUser(req), pid);
  }

  @Delete("projects/:pid/simulations/:sid")
  async removeSimulation(@Req() req: Request, @Param("pid", uuid) pid: string, @Param("sid", uuid) sid: string) {
    await deleteSimulation(await requireUser(req), pid, sid);
    return { ok: true };
  }

  @Post("projects/:pid/batches")
  async batch(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return startBatch(await requireUser(req), pid, body ?? {});
  }

  @Get("projects/:pid/batches/:bid")
  async oneBatch(@Req() req: Request, @Param("pid", uuid) pid: string, @Param("bid", uuid) bid: string) {
    return getBatch(await requireUser(req), pid, bid);
  }

  @Post("projects/:pid/batches/:bid/cancel")
  async stopBatch(@Req() req: Request, @Param("pid", uuid) pid: string, @Param("bid", uuid) bid: string) {
    await cancelBatch(await requireUser(req), pid, bid);
    return { ok: true };
  }

  @Get("projects/:pid/schedules")
  async schedules(@Req() req: Request, @Param("pid", uuid) pid: string) {
    return listSchedules(await requireUser(req), pid);
  }

  @Post("projects/:pid/schedules")
  async addSchedule(@Req() req: Request, @Param("pid", uuid) pid: string, @Body() body: Json) {
    return saveSchedule(await requireUser(req), pid, body ?? {});
  }

  @Delete("projects/:pid/schedules/:sid")
  async removeSchedule(@Req() req: Request, @Param("pid", uuid) pid: string, @Param("sid", uuid) sid: string) {
    await deleteSchedule(await requireUser(req), pid, sid);
    return { ok: true };
  }

  @Post("projects/:pid/schedules/:sid/run")
  async runSchedule(@Req() req: Request, @Param("pid", uuid) pid: string, @Param("sid", uuid) sid: string) {
    return runScheduleNow(await requireUser(req), pid, sid);
  }

  @Post("runs/:rid/cancel")
  async stopRun(@Req() req: Request, @Param("rid", uuid) rid: string) {
    await cancelRun(await requireUser(req), rid);
    return { ok: true };
  }

  @Post("simulations/:sid/runs")
  async run(@Req() req: Request, @Param("sid", uuid) sid: string, @Body() body: Json) {
    return startRun(await requireUser(req), sid, body ?? {});
  }

  @Get("runs/:rid")
  async oneRun(@Req() req: Request, @Param("rid", uuid) rid: string) {
    return getRun(await requireUser(req), rid);
  }

  @Post("queue-ping")
  async ping(@Req() req: Request) {
    return enqueuePing(await requireUser(req));
  }

  @Get("queue-ping/:id")
  async pingStatus(@Req() req: Request, @Param("id", uuid) id: string) {
    const row = await getPing(await requireUser(req), id);
    if (!row) throw new NotFoundException();
    return row;
  }
}

@Module({ controllers: [ApiController] })
export class AppModule {}
