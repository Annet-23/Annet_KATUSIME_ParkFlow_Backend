import { Router } from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";

const router = Router();
router.use(authenticate);

router.get("/", async (req, res, next) => {
    try {
        const [rows] = await pool.execute("SELECT f.id,f.name,f.address,f.timezone FROM facilities f JOIN user_facilities uf ON uf.facility_id=f.id WHERE uf.user_id=? AND f.is_active=TRUE ORDER BY f.name", [req.user.id]);
        res.json({ facilities: rows });
    } catch (error) { next(error); }
});

router.get("/:facilityId/slots", async (req, res, next) => {
    try {
        const facilityId = Number(req.params.facilityId);
        if (!Number.isInteger(facilityId) || facilityId < 1) return res.status(400).json({ error: "Facility ID must be a positive number." });
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [slots] = await pool.execute("SELECT s.id,s.slot_number,s.vehicle_type,s.status,v.registration_number FROM parking_slots s LEFT JOIN parking_sessions ps ON ps.slot_id=s.id AND ps.status='ACTIVE' LEFT JOIN vehicles v ON v.id=ps.vehicle_id WHERE s.facility_id=? ORDER BY s.slot_number", [facilityId]);
        res.json({ facilityId, slots });
    } catch (error) { next(error); }
});

router.post("/:facilityId/slots", allowRoles("OWNER","MANAGER"), async (req, res, next) => {
    try {
        const facilityId = Number(req.params.facilityId);
        const body = z.object({ slotNumber: z.string().trim().min(1).max(20), vehicleType: z.enum(["CAR","MOTORCYCLE","VAN","TRUCK"]) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [result] = await pool.execute("INSERT INTO parking_slots (facility_id,slot_number,vehicle_type) VALUES (?,?,?)", [facilityId,body.slotNumber.toUpperCase(),body.vehicleType]);
        await writeAudit({ userId: req.user.id, facilityId, action: "SLOT_CREATED", entityType: "PARKING_SLOT", entityId: result.insertId, details: body, ip: req.ip });
        res.status(201).json({ slot: { id: result.insertId, facilityId, slotNumber: body.slotNumber.toUpperCase(), vehicleType: body.vehicleType, status: "AVAILABLE" } });
    } catch (error) { next(error); }
});

router.patch("/:facilityId/slots/:slotId", allowRoles("OWNER","MANAGER"), async (req, res, next) => {
    try {
        const facilityId = Number(req.params.facilityId);
        const slotId = Number(req.params.slotId);
        const body = z.object({ status: z.enum(["AVAILABLE","MAINTENANCE"]) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [result] = await pool.execute("UPDATE parking_slots SET status=? WHERE id=? AND facility_id=? AND status<>'OCCUPIED'", [body.status,slotId,facilityId]);
        if (!result.affectedRows) return res.status(409).json({ error: "Slot was not found or is currently occupied." });
        await writeAudit({ userId: req.user.id, facilityId, action: "SLOT_STATUS_CHANGED", entityType: "PARKING_SLOT", entityId: slotId, details: body, ip: req.ip });
        res.json({ slotId, status: body.status });
    } catch (error) { next(error); }
});

router.get("/:facilityId/pricing", async (req, res, next) => {
    try {
        const facilityId = Number(req.params.facilityId);
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [rules] = await pool.execute("SELECT id,vehicle_type,currency,hourly_rate,minimum_fee,max_daily_fee,is_active FROM pricing_rules WHERE facility_id=? ORDER BY vehicle_type", [facilityId]);
        res.json({ facilityId, pricingRules: rules });
    } catch (error) { next(error); }
});

router.put("/:facilityId/pricing/:vehicleType", allowRoles("OWNER","MANAGER"), async (req, res, next) => {
    try {
        const facilityId = Number(req.params.facilityId);
        const vehicleType = z.enum(["CAR","MOTORCYCLE","VAN","TRUCK"]).parse(req.params.vehicleType);
        const body = z.object({ currency: z.string().length(3).toUpperCase().default("UGX"), hourlyRate: z.number().nonnegative(), minimumFee: z.number().nonnegative(), maxDailyFee: z.number().positive().nullable().default(null), isActive: z.boolean().default(true) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        await pool.execute("INSERT INTO pricing_rules (facility_id,vehicle_type,currency,hourly_rate,minimum_fee,max_daily_fee,is_active) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE currency=VALUES(currency),hourly_rate=VALUES(hourly_rate),minimum_fee=VALUES(minimum_fee),max_daily_fee=VALUES(max_daily_fee),is_active=VALUES(is_active)", [facilityId,vehicleType,body.currency,body.hourlyRate,body.minimumFee,body.maxDailyFee,body.isActive]);
        await writeAudit({ userId: req.user.id, facilityId, action: "PRICING_UPDATED", entityType: "PRICING_RULE", entityId: vehicleType, details: body, ip: req.ip });
        res.json({ facilityId, vehicleType, ...body });
    } catch (error) { next(error); }
});

export default router;
