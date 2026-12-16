import { Router } from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { authenticate, userCanAccessFacility } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);

router.get("/dashboard", async (req, res, next) => {
    try {
        const facilityId = Number(req.query.facilityId);
        if (!Number.isInteger(facilityId) || !(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [[counts]] = await pool.execute("SELECT COUNT(*) AS totalSlots, SUM(status='AVAILABLE') AS availableSlots, SUM(status='OCCUPIED') AS occupiedSlots FROM parking_slots WHERE facility_id=?", [facilityId]);
        const [[sessions]] = await pool.execute("SELECT COUNT(*) AS activeSessions FROM parking_sessions WHERE facility_id=? AND status='ACTIVE'", [facilityId]);
        const [[today]] = await pool.execute("SELECT COUNT(*) AS vehiclesToday FROM parking_sessions WHERE facility_id=? AND DATE(entry_time)=CURDATE()", [facilityId]);
        const [[revenue]] = await pool.execute("SELECT COALESCE(SUM(amount),0) AS revenueToday, COALESCE(MAX(currency),'UGX') AS currency FROM payments WHERE facility_id=? AND status='SUCCESS' AND DATE(created_at)=CURDATE()", [facilityId]);
        res.json({ facilityId, slots: counts, activeSessions: sessions.activeSessions, vehiclesToday: today.vehiclesToday, revenueToday: revenue.revenueToday, currency: revenue.currency });
    } catch (error) { next(error); }
});

router.get("/summary", async (req, res, next) => {
    try {
        const query = z.object({ facilityId: z.coerce.number().int().positive(), from: z.string().date(), to: z.string().date() }).parse(req.query);
        if (query.from > query.to) return res.status(400).json({ error: "The from date must be on or before the to date." });
        if (!(await userCanAccessFacility(req.user.id, query.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [rows] = await pool.execute("SELECT DATE(created_at) AS date,COUNT(*) AS paymentCount,COALESCE(SUM(amount),0) AS revenue,currency FROM payments WHERE facility_id=? AND status='SUCCESS' AND created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY) GROUP BY DATE(created_at),currency ORDER BY date", [query.facilityId,query.from,query.to]);
        res.json({ facilityId: query.facilityId, from: query.from, to: query.to, report: rows });
    } catch (error) { next(error); }
});

router.get("/audit", async (req, res, next) => {
    try {
        const facilityId = Number(req.query.facilityId);
        if (!Number.isInteger(facilityId) || !(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [rows] = await pool.execute("SELECT id,user_id,action,entity_type,entity_id,details,ip_address,created_at FROM audit_logs WHERE facility_id=? ORDER BY created_at DESC LIMIT 200", [facilityId]);
        res.json({ auditLogs: rows });
    } catch (error) { next(error); }
});

export default router;
