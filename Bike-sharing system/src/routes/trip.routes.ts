import { Router } from "express";
import { startTrip, endMyTrip, stopTrip, allActiveTrips, allTrips, getMyTrips } from "../controllers/trip.controller.js";
import { authenticate, authorizeAdmin, authorizeCustomer } from "../middleware/auth.middleware.js";

const router = Router();

// User Routes
router.post("/start", authenticate, authorizeCustomer, startTrip);
router.post("/end/:tripId", authenticate, authorizeCustomer, endMyTrip);
router.get("/history", authenticate, authorizeCustomer, getMyTrips);

// Admin Routes
router.get("/active-trips", authenticate, authorizeAdmin, allActiveTrips);
router.get("/all-trips", authenticate, authorizeAdmin, allTrips);
router.post("/stop", authenticate, authorizeAdmin, stopTrip);

export default router;
