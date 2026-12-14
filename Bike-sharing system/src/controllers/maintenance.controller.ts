import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { Bike } from "../models/bikes.model.js";
import { MaintenanceRecord, type MaintenanceStatus } from "../models/maintenance.model.js";
import { Trip } from "../models/trips.model.js";
import { IsNull } from "typeorm";
import { notifyUser, recordActivity } from "../services/activity.service.js";

const validStatuses: MaintenanceStatus[] = ["reported", "in_progress", "completed", "rejected"];

export async function reportBikeIssue(req: Request, res: Response) {
  const bikeCode = typeof req.body?.bike_code === "string" ? req.body.bike_code.trim() : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
  if (!bikeCode || bikeCode.length > 50) return res.status(400).json({ error: "Valid bike_code is required" });
  if (description.length < 5 || description.length > 2000) {
    return res.status(400).json({ error: "Description must be between 5 and 2000 characters" });
  }
  try {
    const record = await AppDataSource.transaction(async (manager) => {
      const bike = await manager.getRepository(Bike).findOne({
        where: { bike_code: bikeCode },
        lock: { mode: "pessimistic_write" },
      });
      if (!bike) return null;
      const maintenance = await manager.getRepository(MaintenanceRecord).save(
        manager.getRepository(MaintenanceRecord).create({
          bike_id: bike.id,
          reporter_user_id: req.user?.role === "user" ? req.user.id : null,
          assigned_admin_id: null,
          status: "reported",
          description,
          resolution_note: null,
        }),
      );
      bike.condition = "damaged";
      if (bike.status !== "rented") bike.status = "maintenance";
      await manager.getRepository(Bike).save(bike);
      if (req.user?.role === "user") {
        await notifyUser(manager, req.user.id, "maintenance_report_received", `Your issue report for bike ${bike.bike_code} was received.`, {
          maintenance_id: maintenance.id,
        });
      }
      await recordActivity(manager, req, "maintenance.reported", "maintenance_record", maintenance.id, {
        bike_id: bike.id,
      });
      return maintenance;
    });
    if (!record) return res.status(404).json({ error: "Bike not found" });
    return res.status(201).json({ message: "Bike issue reported", maintenance: record });
  } catch (error) {
    console.error("Report Bike Issue Error:", error);
    return res.status(500).json({ error: "Unable to report bike issue" });
  }
}

export async function listMaintenanceRecords(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const status = req.query.status;
  if (status && !validStatuses.includes(String(status) as MaintenanceStatus)) {
    return res.status(400).json({ error: "Invalid maintenance status" });
  }
  try {
    const where = status ? { status: String(status) as MaintenanceStatus } : {};
    const [records, total] = await AppDataSource.getRepository(MaintenanceRecord).findAndCount({
      where,
      relations: { bike: true },
      order: { created_at: "DESC" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return res.json({ records, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("List Maintenance Error:", error);
    return res.status(500).json({ error: "Unable to load maintenance records" });
  }
}

export async function updateMaintenanceRecord(req: Request, res: Response) {
  const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  const { status, resolution_note: resolutionNote } = req.body ?? {};
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid maintenance record ID" });
  if (!validStatuses.includes(status)) return res.status(400).json({ error: "Invalid maintenance status" });
  if (["completed", "rejected"].includes(status) &&
      (typeof resolutionNote !== "string" || resolutionNote.trim().length < 3 || resolutionNote.length > 2000)) {
    return res.status(400).json({ error: "A resolution note is required for completed or rejected records" });
  }
  try {
    const result = await AppDataSource.transaction(async (manager) => {
      const repository = manager.getRepository(MaintenanceRecord);
      const record = await repository.findOne({ where: { id }, lock: { mode: "pessimistic_write" } });
      if (!record) return null;
      const bike = await manager.getRepository(Bike).findOne({
        where: { id: record.bike_id },
        lock: { mode: "pessimistic_write" },
      });
      if (!bike) throw new Error("Maintenance bike relation is missing");
      if (status === "completed") {
        const activeTrip = await manager.getRepository(Trip).findOne({
          where: { bike_id: bike.id, end_time: IsNull() },
        });
        if (activeTrip) throw new Error("Cannot return a bike to service while its trip is active");
        bike.condition = "good";
        bike.status = "available";
      } else if (status === "in_progress" && bike.status !== "rented") {
        bike.status = "maintenance";
      } else if (status === "rejected" && bike.status === "maintenance") {
        bike.condition = "damaged";
      }
      record.status = status;
      record.assigned_admin_id = req.user?.id ?? null;
      record.resolution_note = typeof resolutionNote === "string" ? resolutionNote.trim() : null;
      await manager.getRepository(Bike).save(bike);
      const saved = await repository.save(record);
      await recordActivity(manager, req, "maintenance.updated", "maintenance_record", id, {
        status,
        bike_id: bike.id,
      });
      if (record.reporter_user_id) {
        await notifyUser(manager, record.reporter_user_id, "maintenance_updated", `Bike issue report ${id} is now ${status}.`, {
          maintenance_id: id,
          status,
        });
      }
      return saved;
    });
    if (!result) return res.status(404).json({ error: "Maintenance record not found" });
    return res.json({ maintenance: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update maintenance record";
    if (message.includes("active")) return res.status(409).json({ error: message });
    console.error("Update Maintenance Error:", error);
    return res.status(500).json({ error: message });
  }
}
