import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { Trip } from "../models/trips.model.js";
import { QrCode } from "../models/qr_codes.model.js";
import { Setting } from "../models/settings.model.js";
import { User } from "../models/users.model.js";
import { IsNull } from "typeorm";
import { finishOwnRental, finishRentalByQr, RentalError, startRental } from "../services/rental.service.js";

const tripRepo = AppDataSource.getRepository(Trip);
const qrRepo = AppDataSource.getRepository(QrCode);
const settingRepo = AppDataSource.getRepository(Setting);
const userRepo = AppDataSource.getRepository(User);

// Start Trip (User scans Device QR)
export const startTrip = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    const qrValue = req.body?.qr_value;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    if (typeof qrValue !== "string") return res.status(400).json({ error: "QR value is required" });

    const trip = await startRental(AppDataSource, req, userId, qrValue);

    return res.status(201).json({
      message: "Trip started successfully",
      trip_id: trip.id,
      device_id: trip.device_id,
      start_time: trip.start_time,
    });

  } catch (error) {
    if (error instanceof RentalError) return res.status(error.statusCode).json({ error: error.message });
    if (isConcurrencyConflict(error)) return res.status(409).json({ error: "Bike or account already has an active trip" });
    console.error("Start Trip Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

// End trip for the authenticated rider.
export const endMyTrip = async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const tripId = Number(req.params.tripId);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  if (!Number.isSafeInteger(tripId) || tripId < 1) return res.status(400).json({ error: "Invalid trip ID" });

  try {
    const trip = await finishOwnRental(AppDataSource, req, userId, tripId);
    return res.json({
      message: "Trip ended successfully",
      trip_id: trip.id,
      total_minutes: trip.total_minutes,
      total_fare: trip.total_fare,
      currency: "ETB",
      status: trip.status,
    });
  } catch (error) {
    if (error instanceof RentalError) return res.status(error.statusCode).json({ error: error.message });
    if (isConcurrencyConflict(error)) return res.status(409).json({ error: "Trip state changed; refresh and try again" });
    console.error("End User Trip Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

// Admin/attendant confirms trip end by scanning its bike QR code.
export const stopTrip = async (req: Request, res: Response) => {
  try {
    const qrValue = req.body?.qr_value;
    if (typeof qrValue !== "string") return res.status(400).json({ error: "QR value is required" });
    const trip = await finishRentalByQr(AppDataSource, req, qrValue);

    return res.json({
      message: "Trip ended successfully",
      trip_id: trip.id,
      total_minutes: trip.total_minutes,
      total_fare: trip.total_fare,
      currency: "ETB",
      status: trip.status,
    });

  } catch (error) {
    if (error instanceof RentalError) return res.status(error.statusCode).json({ error: error.message });
    if (isConcurrencyConflict(error)) return res.status(409).json({ error: "Trip state changed; refresh and try again" });
    console.error("Stop Trip Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

function isConcurrencyConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = String(error.code);
  return code === "23505" || code === "40001";
}

// Get User Trip History (Paginated)
export const getMyTrips = async (req: Request, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    // Pagination parameters
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const skip = (page - 1) * limit;

    // Get total count - exclude trips from deleted users
    const total = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("trip.user_id = :userId", { userId })
      .andWhere("user.deleted_at IS NULL")
      .getCount();

    // Get paginated trips - exclude trips from deleted users
    const trips = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("trip.user_id = :userId", { userId })
      .andWhere("user.deleted_at IS NULL")
      .orderBy("trip.start_time", "DESC")
      .skip(skip)
      .take(limit)
      .getMany();

    return res.json({
      trips,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error("Get My Trips Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};


// Get All Active Trips (Paginated)
export const allActiveTrips = async (req: Request, res: Response) => {
  try {
    // Pagination parameters
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const skip = (page - 1) * limit;

    // Get total count - exclude trips from deleted users
    const total = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("trip.end_time IS NULL")
      .andWhere("user.deleted_at IS NULL")
      .getCount();

    // Get paginated trips - exclude trips from deleted users
    const trips = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("trip.end_time IS NULL")
      .andWhere("user.deleted_at IS NULL")
      .orderBy("trip.start_time", "DESC")
      .skip(skip)
      .take(limit)
      .getMany();

    return res.json({
      trips,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error("Get All Active Trips Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};

// Get All Trips (Paginated)
export const allTrips = async (req: Request, res: Response) => {
  try {
    // Pagination parameters
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    // Get total count - exclude trips from deleted users
    const total = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("user.deleted_at IS NULL")
      .getCount();

    // Get paginated trips - exclude trips from deleted users
    const trips = await tripRepo
      .createQueryBuilder("trip")
      .innerJoin("trip.user", "user")
      .where("user.deleted_at IS NULL")
      .orderBy("trip.start_time", "DESC")
      .skip(skip)
      .take(limit)
      .getMany();

    return res.json({
      trips,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    console.error("Get All Trips Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};