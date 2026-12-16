import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Facility, ParkingSlot, ParkingSession, Vehicle, PricingRule, Payment, User } from "../models/index.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";
import { calculateFee } from "../services/pricing.js";

const router = Router();
router.use(authenticate);
const idPattern = /^[a-f\d]{24}$/i;
const entrySchema = z.object({ facilityId: z.string().regex(idPattern), slotId: z.string().regex(idPattern), registrationNumber: z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9 -]+$/), vehicleType: z.enum(["CAR", "MOTORCYCLE", "VAN", "TRUCK"]), phoneNumber: z.string().trim().regex(/^\+?[0-9 ()-]{7,30}$/).optional().nullable(), photoReference: z.string().url().max(500).refine(value => ["http:", "https:"].includes(new URL(value).protocol)).optional().nullable() });
const paymentSchema = z.object({ method: z.enum(["CASH", "MOBILE_MONEY"]), provider: z.enum(["MTN", "AIRTEL"]).optional(), amount: z.number().positive(), simulationResult: z.enum(["SUCCESS", "FAILED", "PENDING"]).optional() });

router.post("/vehicles/entry", allowRoles("OWNER", "MANAGER", "ATTENDANT"), async (req, res, next) => {
    try {
        const body = entrySchema.parse(req.body);
        if (!(await userCanAccessFacility(req.user._id, body.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [facility, slot] = await Promise.all([Facility.findById(body.facilityId), ParkingSlot.findOne({ _id: body.slotId, facilityId: body.facilityId })]);
        if (!facility || !facility.isActive) return res.status(404).json({ error: "Facility was not found." });
        if (!slot) return res.status(404).json({ error: "Parking slot was not found." });
        if (slot.status !== "AVAILABLE" || await ParkingSession.exists({ slotId: slot._id, status: "ACTIVE" })) return res.status(409).json({ error: "That parking slot is not available." });
        if (slot.vehicleType !== body.vehicleType) return res.status(400).json({ error: "This parking slot is reserved for a different vehicle type." });
        const registrationNumber = body.registrationNumber.toUpperCase().replace(/\s+/g, " ");
        let vehicle = await Vehicle.findOne({ registrationNumber });
        if (vehicle && await ParkingSession.exists({ vehicleId: vehicle._id, status: "ACTIVE" })) return res.status(409).json({ error: "This vehicle already has an active parking session." });
        if (!vehicle) vehicle = await Vehicle.create({ registrationNumber, vehicleType: body.vehicleType, phoneNumber: body.phoneNumber || null, photoReference: body.photoReference || null });
        else Object.assign(vehicle, { vehicleType: body.vehicleType, phoneNumber: body.phoneNumber || null, photoReference: body.photoReference || null }), await vehicle.save();
        const ticketNumber = "PF-" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
        const entryTime = new Date();
        const session = await ParkingSession.create({ ticketNumber, facilityId: body.facilityId, slotId: slot._id, slotNumber: slot.slotNumber, vehicleId: vehicle._id, registrationNumber, vehicleType: body.vehicleType, phoneNumber: body.phoneNumber || null, photoReference: body.photoReference || null, openedBy: req.user._id, status: "ACTIVE", entryTime });
        await writeAudit({ userId: req.user._id, facilityId: body.facilityId, action: "VEHICLE_ENTRY", entityType: "PARKING_SESSION", entityId: session._id, details: { ticketNumber, registrationNumber, slot: slot.slotNumber }, ip: req.ip });
        res.status(201).json({ session: { id: session._id, sessionId: session._id, ticket: ticketNumber, ticketNumber, entryTime, slotNumber: slot.slotNumber } });
    } catch (error) { next(error); }
});

router.get("/sessions", async (req, res, next) => {
    try {
        const facilityId = String(req.query.facilityId || "");
        if (!idPattern.test(facilityId)) return res.status(400).json({ error: "facilityId is required." });
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        if (req.query.status && !["ACTIVE", "COMPLETED"].includes(req.query.status)) return res.status(400).json({ error: "Status must be ACTIVE or COMPLETED." });
        const status = req.query.status || "ACTIVE";
        const search = String(req.query.search || "").trim().slice(0, 60);
        const filter = { facilityId, status };
        if (search) filter.$or = [{ ticketNumber: { $regex: search, $options: "i" } }, { registrationNumber: { $regex: search, $options: "i" } }];
        const sessions = await ParkingSession.find(filter).sort({ entryTime: -1 }).limit(100).lean();
        res.json({ sessions: sessions.map(session => ({ ...session, id: session._id, slotNumber: session.slotNumber, registration_number: session.registrationNumber, vehicle_type: session.vehicleType, phone_number: session.phoneNumber, photo_reference: session.photoReference, ticket_number: session.ticketNumber, entry_time: session.entryTime, exit_time: session.exitTime, duration_minutes: session.durationMinutes, total_fee: session.totalFee })) });
    } catch (error) { next(error); }
});

router.get("/sessions/:id", async (req, res, next) => {
    try {
        if (!idPattern.test(req.params.id)) return res.status(400).json({ error: "Session ID is invalid." });
        const session = await ParkingSession.findById(req.params.id).lean();
        if (!session) return res.status(404).json({ error: "Parking session was not found." });
        if (!(await userCanAccessFacility(req.user._id, session.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        res.json({ session: { ...session, id: session._id, registration_number: session.registrationNumber, vehicle_type: session.vehicleType, phone_number: session.phoneNumber, photo_reference: session.photoReference, slot_number: session.slotNumber, ticket_number: session.ticketNumber, entry_time: session.entryTime } });
    } catch (error) { next(error); }
});

router.post("/sessions/:id/quote", async (req, res, next) => {
    try {
        if (!idPattern.test(req.params.id)) return res.status(400).json({ error: "Session ID is invalid." });
        const session = await ParkingSession.findById(req.params.id).lean();
        if (!session) return res.status(404).json({ error: "Parking session was not found." });
        if (!(await userCanAccessFacility(req.user._id, session.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        if (session.status !== "ACTIVE") return res.status(409).json({ error: "This session is not active." });
        const rule = await PricingRule.findOne({ facilityId: session.facilityId, vehicleType: session.vehicleType, isActive: true }).lean();
        if (!rule) return res.status(409).json({ error: "No active pricing rule exists for this vehicle type." });
        res.json({ quote: { sessionId: session._id, ...calculateFee(session.entryTime, new Date(), rule) } });
    } catch (error) { next(error); }
});

router.post("/sessions/:id/payments", allowRoles("OWNER", "MANAGER", "ATTENDANT", "CASHIER"), async (req, res, next) => {
    try {
        if (!idPattern.test(req.params.id)) return res.status(400).json({ error: "Session ID is invalid." });
        const body = paymentSchema.parse(req.body);
        const idempotencyKey = req.get("Idempotency-Key");
        if (body.method === "MOBILE_MONEY" && !body.provider) return res.status(400).json({ error: "Select the simulated mobile money provider MTN or AIRTEL." });
        if (!idempotencyKey || idempotencyKey.length > 80) return res.status(400).json({ error: "Provide an Idempotency-Key header (up to 80 characters)." });
        if (body.method === "CASH" && !["OWNER", "MANAGER", "CASHIER"].includes(req.user.role)) return res.status(403).json({ error: "Only an owner, manager or cashier can record cash payments." });
        const prior = await Payment.findOne({ idempotencyKey }).lean();
        if (prior) {
            if (String(prior.sessionId) !== req.params.id || prior.method !== body.method || Number(prior.amount) !== Number(body.amount)) return res.status(409).json({ error: "This Idempotency-Key was used for a different payment." });
            if (!(await userCanAccessFacility(req.user._id, prior.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
            return res.json({ payment: prior, repeated: true });
        }
        const session = await ParkingSession.findById(req.params.id);
        if (!session) return res.status(404).json({ error: "Parking session was not found." });
        if (!(await userCanAccessFacility(req.user._id, session.facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        if (session.status !== "ACTIVE") return res.status(409).json({ error: "This session has already been completed." });
        const rule = await PricingRule.findOne({ facilityId: session.facilityId, vehicleType: session.vehicleType, isActive: true }).lean();
        if (!rule) return res.status(409).json({ error: "No active pricing rule exists for this vehicle type." });
        const fee = calculateFee(session.entryTime, new Date(), rule);
        if (Number(body.amount.toFixed(2)) !== fee.amount) return res.status(400).json({ error: "Payment amount must match the current server fee.", expectedAmount: fee.amount, currency: fee.currency });
        const status = body.method === "CASH" ? "SUCCESS" : (body.simulationResult || "PENDING");
        const reference = "PAY-" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
        const payment = await Payment.create({ sessionId: session._id, facilityId: session.facilityId, receivedBy: req.user._id, idempotencyKey, reference, method: body.method, provider: body.method === "CASH" ? "NONE" : body.provider, amount: fee.amount, currency: fee.currency, status, simulatedResult: body.method === "MOBILE_MONEY" ? status : null });
        if (status === "SUCCESS") {
            const exitTime = new Date();
            const finalFee = calculateFee(session.entryTime, exitTime, rule);
            const completed = await ParkingSession.findOneAndUpdate({ _id: session._id, status: "ACTIVE" }, { status: "COMPLETED", exitTime, durationMinutes: finalFee.minutes, totalFee: finalFee.amount, currency: finalFee.currency, closedBy: req.user._id }, { returnDocument: "after" });
            if (!completed) {
                await Payment.updateOne({ _id: payment._id }, { status: "FAILED", simulatedResult: "FAILED" });
                return res.status(409).json({ error: "This session has already been completed." });
            }
        }
        await writeAudit({ userId: req.user._id, facilityId: session.facilityId, action: "PAYMENT_" + status, entityType: "PAYMENT", entityId: payment._id, details: { reference, method: body.method, amount: fee.amount }, ip: req.ip });
        res.status(201).json({ payment: { id: payment._id, reference, method: payment.method, provider: payment.provider, amount: payment.amount, currency: payment.currency, status, receipt: status === "SUCCESS" ? { ticketNumber: session.ticketNumber, reference, amount: fee.amount, currency: fee.currency } : null }, repeated: false });
    } catch (error) { next(error); }
});

router.post("/facilities", allowRoles("OWNER", "MANAGER"), async (req, res, next) => {
    try {
        const body = z.object({ name: z.string().trim().min(2).max(140), address: z.string().trim().min(2).max(255), timezone: z.string().max(60).default("Africa/Kampala") }).parse(req.body);
        if (req.user.role !== "OWNER") return res.status(403).json({ error: "Only the parking owner can create a facility." });
        const facility = await Facility.create(body);
        await User.updateOne({ _id: req.user._id }, { $addToSet: { facilityIds: facility._id } });
        await writeAudit({ userId: req.user._id, facilityId: facility._id, action: "FACILITY_CREATED", entityType: "FACILITY", entityId: facility._id, ip: req.ip });
        res.status(201).json({ facility: { id: facility._id, ...body } });
    } catch (error) { next(error); }
});

export default router;

