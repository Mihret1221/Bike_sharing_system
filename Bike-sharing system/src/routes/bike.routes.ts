import { Router } from "express";
import { listAvailableBikes, listBikes, updateBike, validateBikeQr } from "../controllers/bike.controller.js";
import { authenticate, authorizeAdmin, authorizeCustomer } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/available", listAvailableBikes);
router.post("/validate-qr", authenticate, authorizeCustomer, validateBikeQr);
router.get("/", authenticate, authorizeAdmin, listBikes);
router.patch("/:id", authenticate, authorizeAdmin, updateBike);

export default router;
