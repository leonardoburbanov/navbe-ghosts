import { and, asc, eq } from "drizzle-orm";
import { db } from "./db.js";
import { member, project } from "./schema.js";

export class ForbiddenError extends Error {}
export class InvalidInputError extends Error {}

/** Every query that touches tenant data goes through this. */
export async function requireMember(userId: string, organizationId: string) {
  const [row] = await db()
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)));
  if (!row) throw new ForbiddenError("You are not a member of this organization");
  return row.role;
}

export async function listProjects(userId: string, organizationId: string) {
  await requireMember(userId, organizationId);
  return db().select().from(project).where(eq(project.organizationId, organizationId)).orderBy(asc(project.createdAt));
}

export async function createProject(userId: string, organizationId: string, name: unknown) {
  await requireMember(userId, organizationId);
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean || clean.length > 80) throw new InvalidInputError("El nombre debe tener entre 1 y 80 caracteres");
  const [row] = await db().insert(project).values({ organizationId, name: clean }).onConflictDoNothing().returning();
  if (!row) throw new InvalidInputError("A project with that name already exists");
  return row;
}

/** Every project the user can reach, across organizations (for the MCP). */
export async function listUserProjects(userId: string) {
  return db()
    .select({ id: project.id, name: project.name, organizationId: project.organizationId })
    .from(project)
    .innerJoin(member, eq(member.organizationId, project.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(asc(project.createdAt));
}
