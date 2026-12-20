import { BadRequestException, Catch, ForbiddenException, HttpException, UnauthorizedException } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import { auth, ForbiddenError, InvalidInputError } from "@navbe/core";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";

/** Returns the signed-in user id. Writes must also come from our own origin. */
export async function requireUser(req: Request) {
  if (req.method !== "GET" && req.headers.origin && req.headers.origin !== new URL((await auth().$context).baseURL).origin)
    throw new ForbiddenException("Origen no permitido");
  const session = await auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) throw new UnauthorizedException();
  return session.user.id;
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const mapped =
      error instanceof HttpException ? error
      : error instanceof ForbiddenError ? new ForbiddenException(error.message)
      : error instanceof InvalidInputError ? new BadRequestException(error.message)
      : undefined;
    if (!mapped) console.error(error);
    const res = host.switchToHttp().getResponse<Response>();
    res.status(mapped?.getStatus() ?? 500).json(mapped?.getResponse() ?? { statusCode: 500, message: "Error interno" });
  }
}
