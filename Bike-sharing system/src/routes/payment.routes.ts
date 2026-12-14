import { Router } from "express";
import { startPayment, handleChapaCallback, handleTelebirrCallback, getMyPayments } from "../controllers/payment.controller.js";
import { authenticate, authorizeCustomer } from "../middleware/auth.middleware.js";

const router = Router();

// Initiate Payment (Protected)
router.post("/initiate", authenticate, authorizeCustomer, startPayment);
router.get("/history", authenticate, authorizeCustomer, getMyPayments);

// Webhooks (Public)
router.post("/callback/chapa", handleChapaCallback);
router.post("/callback/telebirr", handleTelebirrCallback);

export default router;
