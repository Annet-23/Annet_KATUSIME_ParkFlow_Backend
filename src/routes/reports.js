import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { ParkingSlot, ParkingSession, Payment, AuditLog } from "../models/index.js";
import { authenticate, userCanAccessFacility } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

router.get("/dashboard", async (req, res, next) => {
    try {
        const facilityId = String(req.query.facilityId || "");
        if (!/^[a-f\d]{24}$/i.test(facilityId)) return res.status(400).json({ error: "facilityId is required." });
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const [slots, occupied, maintenance, activeSessions, vehiclesToday, payments] = await Promise.all([
            ParkingSlot.countDocuments({ facilityId }),
            ParkingSession.countDocuments({ facilityId, status: "ACTIVE" }),
            ParkingSlot.countDocuments({ facilityId, status: "MAINTENANCE" }),
            ParkingSession.countDocuments({ facilityId, status: "ACTIVE" }),
            ParkingSession.countDocuments({ facilityId, entryTime: { $gte: start } }),
            Payment.find({ facilityId, status: "SUCCESS", createdAt: { $gte: start } }).select("amount currency").lean()
        ]);
        res.json({ facilityId, slots: { totalSlots: slots, occupiedSlots: occupied, availableSlots: Math.max(0, slots - occupied - maintenance) }, activeSessions, vehiclesToday, revenueToday: payments.reduce((sum, payment) => sum + payment.amount, 0), currency: payments[0]?.currency || "UGX" });
    } catch (error) { next(error); }
});

router.get("/summary", async (req, res, next) => {
    try {
        const query = z.object({ facilityId: z.string().regex(/^[a-f\d]{24}$/i), from: z.string().date(), to: z.string().date() }).parse(req.query);
        if (query.from > query.to) return res.status(400).json({ error: "The from date must be on or before the to date." });
        if (!(await userCanAccessFacility(req.user._id, query.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const from = new Date(`${query.from}T00:00:00.000Z`);
        const to = new Date(`${query.to}T23:59:59.999Z`);
        const report = await Payment.aggregate([{ $match: { facilityId: new mongoose.Types.ObjectId(query.facilityId), status: "SUCCESS", createdAt: { $gte: from, $lte: to } } }, { $group: { _id: { date: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, currency: "$currency" }, paymentCount: { $sum: 1 }, revenue: { $sum: "$amount" } } }, { $sort: { "_id.date": 1 } }, { $project: { _id: 0, date: "$_id.date", currency: "$_id.currency", paymentCount: 1, revenue: 1 } }]);
        res.json({ facilityId: query.facilityId, from: query.from, to: query.to, report });
    } catch (error) { next(error); }
});

router.get("/audit", async (req, res, next) => {
    try {
        const facilityId = String(req.query.facilityId || "");
        if (!/^[a-f\d]{24}$/i.test(facilityId)) return res.status(400).json({ error: "facilityId is required." });
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const auditLogs = await AuditLog.find({ facilityId }).sort({ createdAt: -1 }).limit(200).lean();
        res.json({ auditLogs: auditLogs.map(log => ({ ...log, created_at: log.createdAt, user_id: log.userId, entity_type: log.entityType, entity_id: log.entityId, ip_address: log.ipAddress })) });
    } catch (error) { next(error); }
});

export default router;

