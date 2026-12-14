import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { Bike, type BikeCondition, type BikeStatus } from "../models/bikes.model.js";
import { QrCode } from "../models/qr_codes.model.js";
import { recordActivity } from "../services/activity.service.js";

const allowedConditions: BikeCondition[] = ["good", "fair", "damaged"];
const allowedStatuses: BikeStatus[] = ["available", "maintenance", "inactive"];

function parseId(value: string | string[] | undefined): number | null {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function listAvailableBikes(_req: Request, res: Response) {
  try {
    const bikes = await AppDataSource.getRepository(Bike).createQueryBuilder("bike")
      .innerJoin(QrCode, "qr", "qr.bike_id = bike.id AND qr.is_active = true")
      .select(["bike.id", "bike.bike_code", "bike.location", "bike.condition", "bike.latitude", "bike.longitude"])
      .where("bike.status = :status", { status: "available" })
      .andWhere("bike.condition != :damaged", { damaged: "damaged" })
      .orderBy("bike.bike_code", "ASC")
      .getMany();
    return res.json({ bikes });
  } catch (error) {
    console.error("List Available Bikes Error:", error);
    return res.status(500).json({ error: "Unable to load available bikes" });
  }
}

export async function validateBikeQr(req: Request, res: Response) {
  const qrValue = req.body?.qr_value;
  if (typeof qrValue !== "string" || !qrValue.trim()) {
    return res.status(400).json({ error: "QR value is required" });
  }
  try {
    const qr = await AppDataSource.getRepository(QrCode).findOne({
      where: { qr_value: qrValue.trim(), is_active: true },
    });
    if (!qr) return res.status(404).json({ valid: false, error: "Invalid or inactive QR code" });
    const bike = await AppDataSource.getRepository(Bike).findOne({ where: { id: qr.bike_id ?? 0 } });
    if (!bike) return res.status(409).json({ valid: false, error: "QR is not linked to a registered bike" });
    const available = bike.status === "available" && bike.condition !== "damaged";
    return res.status(200).json({
      valid: true,
      available,
      bike: { id: bike.id, bike_code: bike.bike_code, location: bike.location, condition: bike.condition },
      message: available ? "Bike is available" : "Bike is not available for rental",
    });
  } catch (error) {
    console.error("Validate Bike QR Error:", error);
    return res.status(500).json({ error: "Unable to validate QR code" });
  }
}

export async function listBikes(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const status = req.query.status;
  if (status && !["available", "rented", "maintenance", "inactive"].includes(String(status))) {
    return res.status(400).json({ error: "Invalid bike status" });
  }
  try {
    const [bikes, total] = await AppDataSource.getRepository(Bike).findAndCount({
      where: status ? { status: String(status) as BikeStatus } : {},
      order: { bike_code: "ASC" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return res.json({ bikes, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("List Bikes Error:", error);
    return res.status(500).json({ error: "Unable to load bikes" });
  }
}

export async function updateBike(req: Request, res: Response) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid bike ID" });
  const { status, condition, location, latitude, longitude } = req.body ?? {};
  if (status !== undefined && !allowedStatuses.includes(status)) {
    return res.status(400).json({ error: "Bike status can be available, maintenance, or inactive" });
  }
  if (condition !== undefined && !allowedConditions.includes(condition)) {
    return res.status(400).json({ error: "Invalid bike condition" });
  }
  if (location !== undefined && location !== null && (typeof location !== "string" || location.length > 255)) {
    return res.status(400).json({ error: "Location must be at most 255 characters" });
  }
  for (const [name, value] of [["latitude", latitude], ["longitude", longitude]] as const) {
    if (value !== undefined && value !== null && (typeof value !== "number" || !Number.isFinite(value))) {
      return res.status(400).json({ error: `${name} must be a valid number` });
    }
  }
  if (latitude != null && (latitude < -90 || latitude > 90)) return res.status(400).json({ error: "Latitude must be between -90 and 90" });
  if (longitude != null && (longitude < -180 || longitude > 180)) return res.status(400).json({ error: "Longitude must be between -180 and 180" });

  try {
    const bike = await AppDataSource.transaction(async (manager) => {
      const current = await manager.getRepository(Bike).findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!current) return null;
      if (current.status === "rented" && status !== undefined && status !== "rented") {
        return "Bike has an active rental and cannot be taken out of service or made available";
      }
      if (status === "available" && condition === "damaged") {
        return "A damaged bike cannot be marked available";
      }
      if (condition !== undefined) current.condition = condition;
      if (location !== undefined) current.location = location;
      if (latitude !== undefined) current.latitude = latitude == null ? null : String(latitude);
      if (longitude !== undefined) current.longitude = longitude == null ? null : String(longitude);
      if (status !== undefined) current.status = status;
      else if (current.condition === "damaged" && current.status === "available") current.status = "maintenance";
      await manager.getRepository(Bike).save(current);
      await recordActivity(manager, req, "bike.updated", "bike", current.id, {
        status: current.status,
        condition: current.condition,
        location: current.location,
      });
      return current;
    });
    if (!bike) return res.status(404).json({ error: "Bike not found" });
    if (typeof bike === "string") return res.status(409).json({ error: bike });
    return res.json({ bike });
  } catch (error) {
    console.error("Update Bike Error:", error);
    return res.status(500).json({ error: "Unable to update bike" });
  }
}
