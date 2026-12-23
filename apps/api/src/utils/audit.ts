import type { Request } from 'express'
import { db, schema, type Executor } from '../db/client.ts'
export async function audit(req: Request, action: string, entity: string, entityId?: string | null, detail?: unknown, ex: Executor = db) {
  await ex.insert(schema.auditLogs).values({ actorId: req.user?.id, actorEmail: req.user?.email, action, entity, entityId, detail, ip: req.ip })
}
