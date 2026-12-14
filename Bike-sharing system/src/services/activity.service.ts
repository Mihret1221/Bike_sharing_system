import type { Request } from "express";
import type { EntityManager } from "typeorm";
import { AuditLog } from "../models/audit_logs.model.js";
import { Notification } from "../models/notifications.model.js";

export async function recordActivity(
  manager: EntityManager,
  request: Request,
  action: string,
  entity: string,
  entityId: number | string | null,
  details: Record<string, unknown> | null = null,
): Promise<void> {
  await manager.getRepository(AuditLog).insert({
    actor_id: request.user?.id ?? null,
    actor_role: request.user?.role ?? null,
    action,
    entity,
    entity_id: entityId == null ? null : String(entityId),
    ip_address: request.ip || null,
    details,
  });
}

export async function notifyUser(
  manager: EntityManager,
  userId: number,
  type: string,
  message: string,
  metadata: Record<string, unknown> | null = null,
): Promise<void> {
  await manager.getRepository(Notification).insert({
    user_id: userId,
    type,
    message,
    metadata,
    read_at: null,
  });
}
