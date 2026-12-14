import { Router } from "express";
import { listMaintenanceRecords, reportBikeIssue, updateMaintenanceRecord } from "../controllers/maintenance.controller.js";
import { authenticate, authorizeMaintenance } from "../middleware/auth.middleware.js";

const router = Router();

router.post("/reports", authenticate, reportBikeIssue);
router.get("/records", authenticate, authorizeMaintenance, listMaintenanceRecords);
router.patch("/records/:id", authenticate, authorizeMaintenance, updateMaintenanceRecord);

export default router;
