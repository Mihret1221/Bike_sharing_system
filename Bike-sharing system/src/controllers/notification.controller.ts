import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { Notification } from "../models/notifications.model.js";

const notificationRepo = AppDataSource.getRepository(Notification);

export async function listMyNotifications(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  try {
    const [notifications, total] = await notificationRepo.findAndCount({
      where: { user_id: userId },
      order: { created_at: "DESC" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return res.json({ notifications, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("List Notifications Error:", error);
    return res.status(500).json({ error: "Unable to load notifications" });
  }
}

export async function markNotificationRead(req: Request, res: Response) {
  const userId = req.user?.id;
  const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid notification ID" });
  try {
    const result = await notificationRepo.update({ id, user_id: userId, read_at: null }, { read_at: new Date() });
    if (!result.affected) {
      const exists = await notificationRepo.exist({ where: { id, user_id: userId } });
      return exists ? res.json({ message: "Notification already read" }) : res.status(404).json({ error: "Notification not found" });
    }
    return res.json({ message: "Notification marked as read" });
  } catch (error) {
    console.error("Mark Notification Read Error:", error);
    return res.status(500).json({ error: "Unable to update notification" });
  }
}
