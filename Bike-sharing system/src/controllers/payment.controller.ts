import crypto from "crypto";
import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { Payment } from "../models/payments.model.js";
import { Receipt } from "../models/receipts.model.js";
import { Trip } from "../models/trips.model.js";
import { User } from "../models/users.model.js";
import { notifyUser, recordActivity } from "../services/activity.service.js";
import {
  initiatePayment,
  PaymentProviderError,
  verifyPayment,
  type PaymentMethod,
} from "../services/payment.service.js";

const paymentRepo = AppDataSource.getRepository(Payment);
const paymentMethods: PaymentMethod[] = ["chapa", "telebirr"];

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === "string" && paymentMethods.includes(value as PaymentMethod);
}

function getCallbackReference(req: Request, method: PaymentMethod): string | null {
  const raw = method === "chapa"
    ? req.body?.tx_ref ?? req.query.tx_ref
    : req.body?.out_trade_no ?? req.query.out_trade_no;
  return typeof raw === "string" && raw.length <= 255 ? raw : null;
}

async function settlePayment(method: PaymentMethod, reference: string, request: Request) {
  const payment = await paymentRepo.findOne({ where: { reference } });
  if (!payment || payment.method !== method) {
    return { status: "not_found" as const };
  }
  if (payment.status === "paid") return { status: "paid" as const, payment };

  const verification = await verifyPayment(method, reference, Number(payment.amount));
  if (verification.status === "pending") return { status: "pending" as const, payment };

  return AppDataSource.transaction("SERIALIZABLE", async (manager) => {
    const lockedPayment = await manager.getRepository(Payment).findOne({
      where: { id: payment.id },
      lock: { mode: "pessimistic_write" },
    });
    if (!lockedPayment) return { status: "not_found" as const };
    if (lockedPayment.status === "paid") return { status: "paid" as const, payment: lockedPayment };

    lockedPayment.verified_at = new Date();
    lockedPayment.provider_transaction_id = verification.providerTransactionId;
    if (verification.status === "failed") {
      lockedPayment.status = "failed";
      lockedPayment.failure_reason = verification.message || "Provider verification reported failure";
      await manager.getRepository(Payment).save(lockedPayment);
      await recordActivity(manager, request, "payment.failed", "payment", lockedPayment.id, {
        reference,
        method,
        reason: lockedPayment.failure_reason,
      });
      return { status: "failed" as const, payment: lockedPayment };
    }

    const trip = await manager.getRepository(Trip).findOne({
      where: { id: lockedPayment.trip_id },
      lock: { mode: "pessimistic_write" },
    });
    if (!trip || !trip.end_time || Math.round(Number(trip.total_fare) * 100) !== Math.round(Number(lockedPayment.amount) * 100)) {
      lockedPayment.status = "failed";
      lockedPayment.failure_reason = "Trip state or amount does not match the payment";
      await manager.getRepository(Payment).save(lockedPayment);
      return { status: "failed" as const, payment: lockedPayment };
    }

    lockedPayment.status = "paid";
    lockedPayment.failure_reason = null;
    await manager.getRepository(Payment).save(lockedPayment);
    trip.payment_id = lockedPayment.id;
    trip.status = "completed";
    await manager.getRepository(Trip).save(trip);

    const receiptRepo = manager.getRepository(Receipt);
    let receipt = await receiptRepo.findOne({ where: { payment_id: lockedPayment.id } });
    if (!receipt) {
      receipt = await receiptRepo.save(receiptRepo.create({
        payment_id: lockedPayment.id,
        receipt_number: `CAB-${crypto.randomUUID()}`,
        details: {
          trip_id: trip.id,
          user_id: trip.user_id,
          bike_code: trip.device_id,
          amount: Number(lockedPayment.amount),
          currency: process.env.PAYMENT_CURRENCY || "ETB",
          method,
          reference,
          paid_at: new Date().toISOString(),
        },
      }));
    }
    await notifyUser(manager, trip.user_id, "payment_succeeded", "Your trip payment was confirmed.", {
      trip_id: trip.id,
      payment_id: lockedPayment.id,
      receipt_id: receipt.id,
    });
    await recordActivity(manager, request, "payment.paid", "payment", lockedPayment.id, {
      reference,
      method,
      trip_id: trip.id,
      receipt_id: receipt.id,
    });
    return { status: "paid" as const, payment: lockedPayment, receipt };
  });
}

export const startPayment = async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { trip_id: tripIdValue, method } = req.body ?? {};
  const tripId = Number(tripIdValue);
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  if (!Number.isSafeInteger(tripId) || tripId < 1) return res.status(400).json({ error: "A valid trip ID is required" });
  if (!isPaymentMethod(method)) return res.status(400).json({ error: "Payment method must be chapa or telebirr" });

  try {
    const payment = await AppDataSource.transaction("SERIALIZABLE", async (manager) => {
      const trip = await manager.getRepository(Trip).findOne({
        where: { id: tripId, user_id: userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!trip) throw new PaymentProviderError("Trip not found", 404);
      if (!trip.end_time || trip.status === "active") throw new PaymentProviderError("End the trip before paying", 409);
      if (!trip.total_fare || Number(trip.total_fare) <= 0) throw new PaymentProviderError("Trip has no payable fare", 400);
      if (trip.status === "completed") throw new PaymentProviderError("Trip has already been paid", 409);
      const pending = await manager.getRepository(Payment).findOne({
        where: { trip_id: trip.id, status: "pending" },
        lock: { mode: "pessimistic_write" },
      });
      if (pending) return pending;

      const user = await manager.getRepository(User).findOne({ where: { id: userId } });
      if (!user?.email) throw new PaymentProviderError("A verified email address is required to initiate payment", 400);
      const reference = `CAB-${crypto.randomUUID()}`;
      const created = manager.getRepository(Payment).create({
        trip_id: trip.id,
        trip,
        method,
        amount: Number(trip.total_fare),
        status: "pending",
        reference,
        provider_transaction_id: null,
        checkout_url: null,
        failure_reason: null,
        verified_at: null,
      });
      return manager.getRepository(Payment).save(created);
    });

    if (payment.method !== method) {
      return res.status(409).json({ error: "A payment is already pending with another provider", reference: payment.reference });
    }
    if (payment.checkout_url) {
      return res.json({ message: "Payment already initiated", paymentUrl: payment.checkout_url, reference: payment.reference });
    }

    const user = await AppDataSource.getRepository(User).findOne({ where: { id: userId } });
    if (!user?.email || !payment.reference) return res.status(400).json({ error: "A verified email address is required to initiate payment" });
    const initiated = await initiatePayment(method, Number(payment.amount), payment.reference, {
      email: user.email,
      name: user.name,
    });
    payment.checkout_url = initiated.checkoutUrl;
    payment.provider_transaction_id = initiated.providerTransactionId;
    await paymentRepo.save(payment);
    await AppDataSource.transaction((manager) => recordActivity(manager, req, "payment.initiated", "payment", payment.id, {
      trip_id: payment.trip_id,
      reference: payment.reference,
      method,
    }));
    return res.status(201).json({
      message: "Payment initiated",
      paymentUrl: initiated.checkoutUrl,
      reference: payment.reference,
      status: payment.status,
    });
  } catch (error) {
    if (error instanceof PaymentProviderError) return res.status(error.statusCode).json({ error: error.message });
    if (typeof error === "object" && error !== null && "code" in error && String(error.code) === "23505") {
      return res.status(409).json({ error: "A payment is already being processed for this trip" });
    }
    console.error("Start Payment Error:", error);
    return res.status(502).json({ error: "Payment provider request failed; check payment status before retrying" });
  }
};

async function handleProviderCallback(method: PaymentMethod, req: Request, res: Response) {
  const reference = getCallbackReference(req, method);
  if (!reference) return res.status(400).json({ error: "Provider transaction reference is required" });
  try {
    const result = await settlePayment(method, reference, req);
    if (result.status === "not_found") return res.status(404).json({ error: "Payment reference not found" });
    if (result.status === "pending") return res.status(202).json({ status: "pending", reference });
    if (result.status === "failed") return res.status(200).json({ status: "failed", reference });
    return res.status(200).json({ status: "paid", reference });
  } catch (error) {
    if (error instanceof PaymentProviderError) return res.status(error.statusCode).json({ error: error.message });
    console.error(`${method} Payment Callback Error:`, error);
    return res.status(503).json({ error: "Unable to verify payment with provider; retry the callback" });
  }
}

export const handleChapaCallback = (req: Request, res: Response) => handleProviderCallback("chapa", req, res);
export const handleTelebirrCallback = (req: Request, res: Response) => handleProviderCallback("telebirr", req, res);

export async function getMyPayments(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: "Unauthorized" });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  try {
    const [payments, total] = await paymentRepo.createQueryBuilder("payment")
      .innerJoin("payment.trip", "trip")
      .where("trip.user_id = :userId", { userId })
      .orderBy("payment.created_at", "DESC")
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return res.json({ payments, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Get My Payments Error:", error);
    return res.status(500).json({ error: "Unable to load payment history" });
  }
}
