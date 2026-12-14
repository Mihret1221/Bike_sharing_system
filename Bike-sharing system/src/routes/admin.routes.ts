import { Router } from "express";
import { registerAdmin, loginAdmin, changePassword, logoutAdmin } from "../controllers/admin.controller.js";
import { authenticate, authorizeAdmin, authorizeSuperAdmin } from "../middleware/auth.middleware.js";
import { createFareRule, getOperationsSummary, listAuditLogs, listFareRules } from "../controllers/operations.controller.js";

const router = Router();

// Only superadmin can register new admins
router.post("/register", authenticate, authorizeSuperAdmin, registerAdmin);
router.post("/login", loginAdmin);
router.post("/change-password", authenticate, authorizeAdmin, changePassword);
router.post("/logout", authenticate, authorizeAdmin, logoutAdmin);
router.get("/reports/summary", authenticate, authorizeAdmin, getOperationsSummary);
router.get("/audit-logs", authenticate, authorizeAdmin, listAuditLogs);
router.get("/fare-rules", authenticate, authorizeAdmin, listFareRules);
router.post("/fare-rules", authenticate, authorizeSuperAdmin, createFareRule);

export default router;
