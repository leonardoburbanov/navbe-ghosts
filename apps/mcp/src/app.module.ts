import { All, Controller, Header, Module, UnauthorizedException } from "@nestjs/common";

@Controller()
class McpController {
  // ponytail: closed until E3 adds OAuth and the MCP handler.
  @All("mcp")
  @Header("WWW-Authenticate", "Bearer")
  mcp() {
    throw new UnauthorizedException();
  }
}

@Module({ controllers: [McpController] })
export class AppModule {}
