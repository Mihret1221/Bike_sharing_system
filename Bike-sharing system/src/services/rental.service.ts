import type { Request } from "express";
import { DataSource, IsNull, LessThanOrEqual } from "typeorm";
import { Bike } from "../models/bikes.model.js";
import { FareRule } from "../models/fare_rules.model.js";
import { QrCode } from "../models/qr_codes.model.js";
import { Trip } from "../models/trips.model.js";
import { User } from "../models/users.model.js";
import { notifyUser, recordActivity } from "./activity.service.js";

export class RentalError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "RentalError";
  }
}

export async function startRental(
  dataSource: DataSource,
  request: Request,
  userId: number,
  qrValue: string,
): Promise<Trip> {
  const normalizedQr = qrValue.trim();
  if (!normalizedQr || normalizedQr.length > 255) {
    throw new RentalError("A valid QR value is required", 400);
  }

  return dataSource.transaction("SERIALIZABLE", async (manager) => {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      lock: { mode: "pessimistic_write" },
    });
    if (!user || user.deleted_at) {
      throw new RentalError("User account is not active", 403);
    }

    const qr = await manager.getRepository(QrCode).findOne({
      where: { qr_value: normalizedQr, is_active: true },
      lock: { mode: "pessimistic_write" },
    });
    if (!qr) throw new RentalError("Invalid or inactive QR code", 404);

    const bike = await manager.getRepository(Bike).findOne({
      where: qr.bike_id ? { id: qr.bike_id } : { bike_code: qr.device_id },
      lock: { mode: "pessimistic_write" },
    });
    if (!bike) throw new RentalError("QR code is not assigned to a registered bike", 409);
    if (bike.status !== "available" || bike.condition === "damaged") {
      throw new RentalError("Bike is not available for rental", 409);
    }

    const existingTrip = await manager.getRepository(Trip).findOne({
      where: { user_id: userId, end_time: IsNull() },
    });
    if (existingTrip) throw new RentalError("You already have an active trip", 409);

    const trip = manager.getRepository(Trip).create({
      user_id: userId,
      device_id: bike.bike_code,
      bike_id: bike.id,
      status: "active",
      start_time: new Date(),
      end_time: null,
      total_minutes: null,
      fare_rate: null,
      total_fare: null,
      payment_id: null,
    });
    await manager.getRepository(Trip).save(trip);

    bike.status = "rented";
    await manager.getRepository(Bike).save(bike);
    await notifyUser(manager, userId, "trip_started", `Trip started with bike ${bike.bike_code}.`, {
      trip_id: trip.id,
      bike_code: bike.bike_code,
    });
    await recordActivity(manager, request, "trip.started", "trip", trip.id, { bike_id: bike.id });
    return trip;
  });
}

async function finishTrip(
  dataSource: DataSource,
  request: Request,
  tripId: number,
  userId?: number,
): Promise<Trip> {
  return dataSource.transaction("SERIALIZABLE", async (manager) => {
    const trip = await manager.getRepository(Trip).findOne({
      where: { id: tripId },
      lock: { mode: "pessimistic_write" },
    });
    if (!trip) throw new RentalError("Trip not found", 404);
    if (userId !== undefined && trip.user_id !== userId) {
      throw new RentalError("You may only end your own trip", 403);
    }
    if (trip.end_time) throw new RentalError("Trip has already ended", 409);

    const bike = await manager.getRepository(Bike).findOne({
      where: trip.bike_id ? { id: trip.bike_id } : { bike_code: trip.device_id },
      lock: { mode: "pessimistic_write" },
    });
    if (!bike) throw new RentalError("Bike record for trip was not found", 409);

    const endTime = new Date();
    const durationMinutes = Math.max(1, Math.ceil((endTime.getTime() - trip.start_time.getTime()) / 60_000));
    const activeFare = await manager.getRepository(FareRule).findOne({
      where: { is_active: true, effective_from: LessThanOrEqual(endTime) },
      order: { effective_from: "DESC", id: "DESC" },
    });
    if (!activeFare) throw new RentalError("No active fare rule is configured", 503);

    const unlockFee = Number(activeFare.unlock_fee);
    const minuteRate = Number(activeFare.per_minute_rate);
    const minimumFare = Number(activeFare.minimum_fare);
    const totalFare = Math.max(minimumFare, unlockFee + durationMinutes * minuteRate);
    if (![unlockFee, minuteRate, minimumFare, totalFare].every(Number.isFinite)) {
      throw new RentalError("Configured fare rule contains invalid values", 500);
    }

    trip.end_time = endTime;
    trip.total_minutes = durationMinutes;
    trip.fare_rate = minuteRate;
    trip.total_fare = totalFare;
    trip.status = "awaiting_payment";
    await manager.getRepository(Trip).save(trip);

    bike.status = bike.condition === "damaged" ? "maintenance" : "available";
    await manager.getRepository(Bike).save(bike);
    await notifyUser(manager, trip.user_id, "trip_ended", `Trip ended. Fare: ${totalFare.toFixed(2)} ${activeFare.currency}.`, {
      trip_id: trip.id,
      total_fare: totalFare,
      currency: activeFare.currency,
    });
    await recordActivity(manager, request, "trip.ended", "trip", trip.id, {
      total_minutes: durationMinutes,
      total_fare: totalFare,
      bike_id: bike.id,
    });
    return trip;
  });
}

export async function finishOwnRental(
  dataSource: DataSource,
  request: Request,
  userId: number,
  tripId: number,
): Promise<Trip> {
  return finishTrip(dataSource, request, tripId, userId);
}

export async function finishRentalByQr(
  dataSource: DataSource,
  request: Request,
  qrValue: string,
): Promise<Trip> {
  const qr = await dataSource.getRepository(QrCode).findOne({
    where: { qr_value: qrValue.trim(), is_active: true },
  });
  if (!qr) throw new RentalError("Invalid or inactive QR code", 404);
  const activeTrip = await dataSource.getRepository(Trip).findOne({
    where: { device_id: qr.device_id, end_time: IsNull() },
  });
  if (!activeTrip) throw new RentalError("No active trip found for this bike", 404);
  return finishTrip(dataSource, request, activeTrip.id);
}
