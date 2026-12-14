import { Router } from "express";
import { listMyNotifications, markNotificationRead } from "../controllers/notification.controller.js";
import { authenticate, authorizeCustomer } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/", authenticate, authorizeCustomer, listMyNotifications);
router.patch("/:id/read", authenticate, authorizeCustomer, markNotificationRead);

export default router;
