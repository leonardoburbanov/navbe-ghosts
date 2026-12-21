import { All, Controller, Module, Post, Req, Res } from "@nestjs/common";
import { auth, mcpResource } from "@navbe/core";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { toNodeHandler } from "better-auth/node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildServer } from "./tools.js";

let node: ReturnType<typeof toNodeHandler> | undefined;
const handler = () =>
  (node ??= toNodeHandler(
    requireMcpAuth(
      auth(),
      // One stateless MCP server per request, scoped to the token user. ponytail: 2025-era clients are served statelessly too, so older Claude builds still connect.
      (request, claims) => createMcpHandler(() => buildServer(String(claims.sub)), { legacy: "stateless" }).fetch(request),
      { resource: mcpResource(), requiredScopes: ["mcp:tools"] },
    ),
  ));

@Controller()
class McpController {
  @Post("mcp")
  post(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    return handler()(req, res);
  }

  @All("mcp")
  other(@Res() res: ServerResponse) {
    res.statusCode = 405;
    res.setHeader("Allow", "POST");
    res.end();
  }
}

@Module({ controllers: [McpController] })
export class AppModule {}
