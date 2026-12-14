import type { Request, Response } from "express";
import { AppDataSource } from "../config/data-source.js";
import { QrCode } from "../models/qr_codes.model.js";
import QRCode from "qrcode";
import { v4 as uuidv4 } from "uuid";
import { Bike } from "../models/bikes.model.js";
import { recordActivity } from "../services/activity.service.js";

const qrRepo = AppDataSource.getRepository(QrCode);

export const generateQr = async (req: Request, res: Response) => {
  try {
    const deviceId = typeof req.body?.device_id === "string" ? req.body.device_id.trim() : "";
    const suppliedValue = typeof req.body?.qr_value === "string" ? req.body.qr_value.trim() : "";
    if (!deviceId || deviceId.length > 50) {
      return res.status(400).json({ error: "Device ID is required" });
    }
    if (suppliedValue.length > 255) return res.status(400).json({ error: "QR value is too long" });
    const finalQrValue = suppliedValue || uuidv4();
    const qrImage = await QRCode.toDataURL(finalQrValue);
    const created = await AppDataSource.transaction(async (manager) => {
      const bikeRepository = manager.getRepository(Bike);
      if (await bikeRepository.findOne({ where: { bike_code: deviceId } })) {
        return null;
      }
      const bike = await bikeRepository.save(bikeRepository.create({
        bike_code: deviceId,
        status: "available",
        condition: "good",
        category_id: null,
        location: null,
        latitude: null,
        longitude: null,
      }));
      const qr = await manager.getRepository(QrCode).save(manager.getRepository(QrCode).create({
        bike_id: bike.id,
        device_id: deviceId,
        qr_value: finalQrValue,
        is_active: true,
      }));
      await recordActivity(manager, req, "bike.registered", "bike", bike.id, { bike_code: bike.bike_code, qr_id: qr.id });
      return { bike, qr };
    });
    if (!created) return res.status(409).json({ error: "A bike with this device ID is already registered" });

    return res.status(201).json({
      message: "QR Code generated successfully",
      bike_id: created.bike.id,
      device_id: created.bike.bike_code,
      qr_value: finalQrValue,
      qr_image: qrImage,
    });

  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && String(error.code) === "23505") {
      return res.status(409).json({ error: "Bike or QR value already exists" });
    }
    console.error("Generate QR Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};


export const GetQrListPaginated = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const skip = (page - 1) * limit;

    const [qrList, total] = await qrRepo.findAndCount({
      where: { is_active: true },
      skip,
      take: limit,
      order: {
        created_at: "DESC",
      },
    });

    return res.json({
      qrList,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Get Qr List Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
};