import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { AuditLog } from "../models/audit_logs.model.js";
import { Bike } from "../models/bikes.model.js";
import { FareRule } from "../models/fare_rules.model.js";
import { MaintenanceRecord } from "../models/maintenance.model.js";
import { Payment } from "../models/payments.model.js";
import { Trip } from "../models/trips.model.js";
import { User } from "../models/users.model.js";
import { recordActivity } from "../services/activity.service.js";

export async function getOperationsSummary(_req: Request, res: Response) {
  try {
    const [users, bikes, trips, activeTrips, pendingPayments, openMaintenance, revenue] = await Promise.all([
      AppDataSource.getRepository(User).count(),
      AppDataSource.getRepository(Bike).count(),
      AppDataSource.getRepository(Trip).count(),
      AppDataSource.getRepository(Trip).countBy({ end_time: null }),
      AppDataSource.getRepository(Payment).countBy({ status: "pending" }),
      AppDataSource.getRepository(MaintenanceRecord).countBy([
        { status: "reported" },
        { status: "in_progress" },
      ]),
      AppDataSource.getRepository(Payment).createQueryBuilder("payment")
        .select("COALESCE(SUM(payment.amount), 0)", "amount")
        .where("payment.status = :status", { status: "paid" })
        .getRawOne<{ amount: string }>(),
    ]);
    const [availableBikes, rentedBikes, maintenanceBikes, inactiveBikes] = await Promise.all([
      AppDataSource.getRepository(Bike).countBy({ status: "available" }),
      AppDataSource.getRepository(Bike).countBy({ status: "rented" }),
      AppDataSource.getRepository(Bike).countBy({ status: "maintenance" }),
      AppDataSource.getRepository(Bike).countBy({ status: "inactive" }),
    ]);
    return res.json({
      users,
      bikes: { total: bikes, available: availableBikes, rented: rentedBikes, maintenance: maintenanceBikes, inactive: inactiveBikes },
      trips: { total: trips, active: activeTrips },
      payments: { pending: pendingPayments, paid_revenue: Number(revenue?.amount || 0), currency: process.env.PAYMENT_CURRENCY || "ETB" },
      open_maintenance_records: openMaintenance,
    });
  } catch (error) {
    console.error("Operations Summary Error:", error);
    return res.status(500).json({ error: "Unable to generate operations summary" });
  }
}

export async function listAuditLogs(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  try {
    const [logs, total] = await AppDataSource.getRepository(AuditLog).findAndCount({
      order: { created_at: "DESC" },
      skip: (page - 1) * limit,
      take: limit,
    });
    return res.json({ logs, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Audit Log Listing Error:", error);
    return res.status(500).json({ error: "Unable to load audit logs" });
  }
}

export async function listFareRules(_req: Request, res: Response) {
  try {
    const rules = await AppDataSource.getRepository(FareRule).find({
      order: { effective_from: "DESC", id: "DESC" },
    });
    return res.json({ rules });
  } catch (error) {
    console.error("Fare Rules Listing Error:", error);
    return res.status(500).json({ error: "Unable to load fare rules" });
  }
}

export async function createFareRule(req: Request, res: Response) {
  const { name, currency, unlock_fee: unlockFee = 0, per_minute_rate: minuteRate, minimum_fare: minimumFare = 0, effective_from: effectiveFrom } = req.body ?? {};
  const numericUnlock = Number(unlockFee);
  const numericRate = Number(minuteRate);
  const numericMinimum = Number(minimumFare);
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 100) {
    return res.status(400).json({ error: "Fare rule name must be between 2 and 100 characters" });
  }
  if (![numericUnlock, numericRate, numericMinimum].every((value) => Number.isFinite(value) && value >= 0)) {
    return res.status(400).json({ error: "Fare values must be valid non-negative numbers" });
  }
  const ruleCurrency = typeof currency === "string" ? currency.toUpperCase() : process.env.PAYMENT_CURRENCY || "ETB";
  if (!/^[A-Z]{3}$/.test(ruleCurrency)) return res.status(400).json({ error: "Currency must be an ISO 4217 code" });
  const startsAt = effectiveFrom === undefined ? new Date() : new Date(effectiveFrom);
  if (Number.isNaN(startsAt.getTime())) return res.status(400).json({ error: "Invalid effective_from date" });

  try {
    const rule = await AppDataSource.transaction(async (manager) => {
      if (startsAt <= new Date()) {
        await manager.getRepository(FareRule).update({ is_active: true }, { is_active: false });
      }
      const saved = await manager.getRepository(FareRule).save(manager.getRepository(FareRule).create({
        name: name.trim(),
        currency: ruleCurrency,
        unlock_fee: numericUnlock.toFixed(2),
        per_minute_rate: numericRate.toFixed(2),
        minimum_fare: numericMinimum.toFixed(2),
        is_active: true,
        effective_from: startsAt,
      }));
      await recordActivity(manager, req, "fare_rule.created", "fare_rule", saved.id, {
        currency: saved.currency,
        effective_from: saved.effective_from.toISOString(),
      });
      return saved;
    });
    return res.status(201).json({ rule });
  } catch (error) {
    console.error("Create Fare Rule Error:", error);
    return res.status(500).json({ error: "Unable to create fare rule" });
  }
}
