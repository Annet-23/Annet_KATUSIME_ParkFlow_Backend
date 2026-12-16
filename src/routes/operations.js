import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool, inTransaction } from "../config/database.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";
import { calculateFee } from "../services/pricing.js";

const router = Router();
router.use(authenticate);router.param("id", (req, res, next, id) => {
    const value = Number(id);
    if (!Number.isInteger(value) || value < 1) return res.status(400).json({ error: "Session ID must be a positive number." });
    req.params.id = String(value);
    next();
});
const entrySchema = z.object({ facilityId: z.number().int().positive(), slotId: z.number().int().positive(), registrationNumber: z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9 -]+$/, "Plate number contains unsupported characters."), vehicleType: z.enum(["CAR","MOTORCYCLE","VAN","TRUCK"]), phoneNumber: z.string().trim().regex(/^\+?[0-9 ()-]{7,30}$/, "Phone number is invalid.").optional().nullable(), photoReference: z.string().url().max(500).refine(value => ["http:","https:"].includes(new URL(value).protocol), "Photo reference must use http or https.").optional().nullable() });
const paymentSchema = z.object({ method: z.enum(["CASH","MOBILE_MONEY"]), provider: z.enum(["MTN","AIRTEL"]).optional(), amount: z.number().positive(), simulationResult: z.enum(["SUCCESS","FAILED","PENDING"]).optional() });

router.post("/vehicles/entry", allowRoles("OWNER","MANAGER","ATTENDANT"), async (req, res, next) => {
    try {
        const body = entrySchema.parse(req.body);
        if (!(await userCanAccessFacility(req.user.id, body.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const registration = body.registrationNumber.toUpperCase();
        const result = await inTransaction(async connection => {
            const [slotRows] = await connection.execute("SELECT id,facility_id,slot_number,vehicle_type,status FROM parking_slots WHERE id=? AND facility_id=? FOR UPDATE", [body.slotId, body.facilityId]);
            if (!slotRows.length) return { error: "Parking slot was not found.", status: 404 };
            const slot = slotRows[0];
            if (slot.status !== "AVAILABLE") return { error: "That parking slot is not available.", status: 409 };
            if (slot.vehicle_type !== body.vehicleType) return { error: "This parking slot is reserved for a different vehicle type.", status: 400 };
            const [vehicleRows] = await connection.execute("SELECT id FROM vehicles WHERE registration_number=? FOR UPDATE", [registration]);
            let vehicleId;
            if (vehicleRows.length) {
                vehicleId = vehicleRows[0].id;
                const [activeRows] = await connection.execute("SELECT id FROM parking_sessions WHERE vehicle_id=? AND status='ACTIVE' LIMIT 1 FOR UPDATE", [vehicleId]);
                if (activeRows.length) return { error: "This vehicle already has an active parking session.", status: 409 };
                await connection.execute("UPDATE vehicles SET vehicle_type=?,phone_number=?,photo_reference=? WHERE id=?", [body.vehicleType, body.phoneNumber || null, body.photoReference || null, vehicleId]);
            } else {
                const [vehicleResult] = await connection.execute("INSERT INTO vehicles (registration_number,vehicle_type,phone_number,photo_reference) VALUES (?,?,?,?)", [registration, body.vehicleType, body.phoneNumber || null, body.photoReference || null]);
                vehicleId = vehicleResult.insertId;
            }
            const ticket = "PF-" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
            const entryTime = new Date();
            const [sessionResult] = await connection.execute("INSERT INTO parking_sessions (ticket_number,facility_id,slot_id,vehicle_id,opened_by,status,entry_time) VALUES (?,?,?,?,?,'ACTIVE',?)", [ticket, body.facilityId, slot.id, vehicleId, req.user.id, entryTime]);
            await connection.execute("UPDATE parking_slots SET status='OCCUPIED' WHERE id=? AND status='AVAILABLE'", [slot.id]);
            return { sessionId: sessionResult.insertId, ticket, entryTime, slotNumber: slot.slot_number };
        });
        if (result.error) return res.status(result.status).json({ error: result.error });
        await writeAudit({ userId: req.user.id, facilityId: body.facilityId, action: "VEHICLE_ENTRY", entityType: "PARKING_SESSION", entityId: result.sessionId, details: { ticket: result.ticket, registrationNumber: registration, slot: result.slotNumber }, ip: req.ip });
        res.status(201).json({ session: result });
    } catch (error) { next(error); }
});

router.get("/sessions", async (req, res, next) => {
    try {
        const facilityId = Number(req.query.facilityId);
        if (!Number.isInteger(facilityId) || facilityId < 1) return res.status(400).json({ error: "facilityId is required." });
        if (!(await userCanAccessFacility(req.user.id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const search = `%${String(req.query.search || "").trim().slice(0, 60)}%`;
        if (req.query.status && !["ACTIVE","COMPLETED"].includes(req.query.status)) return res.status(400).json({ error: "Status must be ACTIVE or COMPLETED." });
        const status = req.query.status || "ACTIVE";
        const [rows] = await pool.execute("SELECT ps.id,ps.ticket_number,ps.status,ps.entry_time,ps.exit_time,ps.duration_minutes,ps.total_fee,ps.currency,v.registration_number,v.vehicle_type,v.phone_number,v.photo_reference,s.slot_number FROM parking_sessions ps JOIN vehicles v ON v.id=ps.vehicle_id JOIN parking_slots s ON s.id=ps.slot_id WHERE ps.facility_id=? AND ps.status=? AND (ps.ticket_number LIKE ? OR v.registration_number LIKE ?) ORDER BY ps.entry_time DESC LIMIT 100", [facilityId,status,search,search]);
        res.json({ sessions: rows });
    } catch (error) { next(error); }
});

router.get("/sessions/:id", async (req, res, next) => {
    try {
        const [rows] = await pool.execute("SELECT ps.*,v.registration_number,v.vehicle_type,v.phone_number,v.photo_reference,s.slot_number FROM parking_sessions ps JOIN vehicles v ON v.id=ps.vehicle_id JOIN parking_slots s ON s.id=ps.slot_id WHERE ps.id=?", [req.params.id]);
        if (!rows.length) return res.status(404).json({ error: "Parking session was not found." });
        if (!(await userCanAccessFacility(req.user.id, rows[0].facility_id))) return res.status(403).json({ error: "You do not have access to this facility." });
        res.json({ session: rows[0] });
    } catch (error) { next(error); }
});

router.post("/sessions/:id/quote", async (req, res, next) => {
    try {
        const [rows] = await pool.execute("SELECT ps.id,ps.facility_id,ps.entry_time,ps.status,v.vehicle_type FROM parking_sessions ps JOIN vehicles v ON v.id=ps.vehicle_id WHERE ps.id=?", [req.params.id]);
        if (!rows.length) return res.status(404).json({ error: "Parking session was not found." });
        const session = rows[0];
        if (!(await userCanAccessFacility(req.user.id, session.facility_id))) return res.status(403).json({ error: "You do not have access to this facility." });
        if (session.status !== "ACTIVE") return res.status(409).json({ error: "This session is not active." });
        const [rules] = await pool.execute("SELECT currency,hourly_rate,minimum_fee,max_daily_fee FROM pricing_rules WHERE facility_id=? AND vehicle_type=? AND is_active=TRUE", [session.facility_id,session.vehicle_type]);
        if (!rules.length) return res.status(409).json({ error: "No active pricing rule exists for this vehicle type." });
        res.json({ quote: { sessionId: session.id, ...calculateFee(session.entry_time, new Date(), rules[0]) } });
    } catch (error) { next(error); }
});

router.post("/sessions/:id/payments", allowRoles("OWNER","MANAGER","ATTENDANT","CASHIER"), async (req, res, next) => {
    try {
        const body = paymentSchema.parse(req.body);
        const idempotencyKey = req.get("Idempotency-Key");
        if (body.method === "MOBILE_MONEY" && !body.provider) return res.status(400).json({ error: "Select the simulated mobile money provider MTN or AIRTEL." });
        if (!idempotencyKey || idempotencyKey.length > 80) return res.status(400).json({ error: "Provide an Idempotency-Key header (up to 80 characters)." });
        if (body.method === "CASH" && !["OWNER","MANAGER","CASHIER"].includes(req.user.role)) return res.status(403).json({ error: "Only an owner, manager or cashier can record cash payments." });
        const result = await inTransaction(async connection => {
            const [existing] = await connection.execute("SELECT id,session_id,facility_id,method,reference,status,amount,currency FROM payments WHERE idempotency_key=?", [idempotencyKey]);
            if (existing.length) {
                const prior = existing[0];
                if (!(await userCanAccessFacility(req.user.id, prior.facility_id))) return { error: "You do not have access to this facility.", status: 403 };
                if (String(prior.session_id) !== String(req.params.id) || prior.method !== body.method || Number(prior.amount) !== Number(body.amount)) return { error: "This Idempotency-Key was already used for a different payment request.", status: 409 };
                return { payment: { id: prior.id, reference: prior.reference, method: prior.method, amount: Number(prior.amount), currency: prior.currency, status: prior.status }, repeated: true };
            }
            const [rows] = await connection.execute("SELECT ps.id,ps.ticket_number,ps.facility_id,ps.slot_id,ps.entry_time,ps.status,v.vehicle_type FROM parking_sessions ps JOIN vehicles v ON v.id=ps.vehicle_id WHERE ps.id=? FOR UPDATE", [req.params.id]);
            if (!rows.length) return { error: "Parking session was not found.", status: 404 };
            const session = rows[0];
            if (!(await userCanAccessFacility(req.user.id, session.facility_id))) return { error: "You do not have access to this facility.", status: 403 };
            if (session.status !== "ACTIVE") return { error: "This session has already been completed.", status: 409 };
            const [rules] = await connection.execute("SELECT currency,hourly_rate,minimum_fee,max_daily_fee FROM pricing_rules WHERE facility_id=? AND vehicle_type=? AND is_active=TRUE", [session.facility_id,session.vehicle_type]);
            if (!rules.length) return { error: "No active pricing rule exists for this vehicle type.", status: 409 };
            const fee = calculateFee(session.entry_time, new Date(), rules[0]);
            if (Number(body.amount.toFixed(2)) !== fee.amount) return { error: "Payment amount must match the current server fee.", status: 400, expectedAmount: fee.amount, currency: fee.currency };
            const status = body.method === "CASH" ? "SUCCESS" : (body.simulationResult || "PENDING");
            const provider = body.method === "CASH" ? "NONE" : body.provider;
            if (body.method === "MOBILE_MONEY" && !provider) return { error: "Select the simulated mobile money provider MTN or AIRTEL.", status: 400 };
            const reference = "PAY-" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
            const [paymentResult] = await connection.execute("INSERT INTO payments (session_id,facility_id,received_by,idempotency_key,reference,method,provider,amount,currency,status,simulated_result) VALUES (?,?,?,?,?,?,?,?,?,?,?)", [session.id,session.facility_id,req.user.id,idempotencyKey,reference,body.method,provider,fee.amount,fee.currency,status,body.method === "MOBILE_MONEY" ? status : null]);
            if (status === "SUCCESS") {
                const exit = new Date();
                const duration = calculateFee(session.entry_time, exit, rules[0]);
                await connection.execute("UPDATE parking_sessions SET status='COMPLETED',exit_time=?,duration_minutes=?,total_fee=?,currency=?,closed_by=? WHERE id=? AND status='ACTIVE'", [exit,duration.minutes,duration.amount,duration.currency,req.user.id,session.id]);
                await connection.execute("UPDATE parking_slots SET status='AVAILABLE' WHERE id=?", [session.slot_id]);
            }
            return { payment: { id: paymentResult.insertId, reference, method: body.method, provider, amount: fee.amount, currency: fee.currency, status, receipt: { ticketNumber: session.ticket_number, reference, amount: fee.amount, currency: fee.currency } }, repeated: false, facilityId: session.facility_id };
        });
        if (result.error) return res.status(result.status).json({ error: result.error, ...(result.expectedAmount ? { expectedAmount: result.expectedAmount, currency: result.currency } : {}) });
        if (!result.repeated) await writeAudit({ userId: req.user.id, facilityId: result.facilityId, action: "PAYMENT_" + result.payment.status, entityType: "PAYMENT", entityId: result.payment.id, details: { reference: result.payment.reference, method: result.payment.method, amount: result.payment.amount }, ip: req.ip });
        res.status(result.repeated ? 200 : 201).json({ payment: result.payment, repeated: result.repeated });
    } catch (error) { next(error); }
});

router.post("/facilities", allowRoles("OWNER","MANAGER"), async (req, res, next) => {
    try {
        const body = z.object({ name: z.string().trim().min(2).max(140), address: z.string().trim().min(2).max(255), timezone: z.string().max(60).default("Africa/Kampala") }).parse(req.body);
        if (req.user.role !== "OWNER") return res.status(403).json({ error: "Only the parking owner can create a facility." });
        const id = await inTransaction(async connection => {
            const [result] = await connection.execute("INSERT INTO facilities (name,address,timezone) VALUES (?,?,?)", [body.name,body.address,body.timezone]);
            await connection.execute("INSERT INTO user_facilities (user_id,facility_id) VALUES (?,?)", [req.user.id,result.insertId]);
            return result.insertId;
        });
        await writeAudit({ userId: req.user.id, facilityId: id, action: "FACILITY_CREATED", entityType: "FACILITY", entityId: id, ip: req.ip });
        res.status(201).json({ facility: { id, ...body } });
    } catch (error) { next(error); }
});

export default router;



