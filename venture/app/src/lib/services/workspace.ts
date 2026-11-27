import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { effectivePlan, type PlanLimits } from '../plans';

export type Workspace = typeof schema.workspaces.$inferSelect;

export async function getWorkspace(id: string): Promise<Workspace | null> {
  const [ws] = await db().select().from(schema.workspaces).where(eq(schema.workspaces.id, id));
  return ws ?? null;
}

export function limitsFor(ws: Workspace): PlanLimits {
  return effectivePlan({ plan: ws.plan, trialEndsAt: ws.trialEndsAt });
}

export async function ownerEmail(ws: Workspace): Promise<string | null> {
  const [u] = await db().select().from(schema.users).where(eq(schema.users.id, ws.ownerId));
  return u?.email ?? null;
}
