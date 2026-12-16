import { Router } from "express";
import { z } from "zod";
import { Facility, ParkingSlot, ParkingSession, PricingRule } from "../models/index.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";

const router = Router();
router.use(authenticate);
const idPattern = /^[a-f\d]{24}$/i;

router.get("/", async (req, res, next) => {
    try {
        const facilities = await Facility.find({ _id: { $in: req.user.facilityIds }, isActive: true }).sort({ name: 1 }).lean();
        res.json({ facilities: facilities.map(f => ({ ...f, id: f._id })) });
    } catch (error) { next(error); }
});

router.get("/:facilityId/slots", async (req, res, next) => {
    try {
        const { facilityId } = req.params;
        if (!idPattern.test(facilityId)) return res.status(400).json({ error: "Facility ID is invalid." });
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const [slots, active] = await Promise.all([ParkingSlot.find({ facilityId }).sort({ slotNumber: 1 }).lean(), ParkingSession.find({ facilityId, status: "ACTIVE" }).select("slotId registrationNumber").lean()]);
        const occupied = new Map(active.map(session => [String(session.slotId), session.registrationNumber]));
        res.json({ facilityId, slots: slots.map(slot => ({ id: slot._id, slotNumber: slot.slotNumber, vehicleType: slot.vehicleType, status: occupied.has(String(slot._id)) ? "OCCUPIED" : slot.status, registrationNumber: occupied.get(String(slot._id)) || null })) });
    } catch (error) { next(error); }
});

router.post("/:facilityId/slots", allowRoles("OWNER", "MANAGER"), async (req, res, next) => {
    try {
        const { facilityId } = req.params;
        const body = z.object({ slotNumber: z.string().trim().min(1).max(20), vehicleType: z.enum(["CAR", "MOTORCYCLE", "VAN", "TRUCK"]) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const slot = await ParkingSlot.create({ facilityId, slotNumber: body.slotNumber.toUpperCase(), vehicleType: body.vehicleType });
        await writeAudit({ userId: req.user._id, facilityId, action: "SLOT_CREATED", entityType: "PARKING_SLOT", entityId: slot._id, details: body, ip: req.ip });
        res.status(201).json({ slot: { id: slot._id, facilityId, slotNumber: slot.slotNumber, vehicleType: slot.vehicleType, status: "AVAILABLE" } });
    } catch (error) { next(error); }
});

router.patch("/:facilityId/slots/:slotId", allowRoles("OWNER", "MANAGER"), async (req, res, next) => {
    try {
        const { facilityId, slotId } = req.params;
        if (![facilityId, slotId].every(id => idPattern.test(id))) return res.status(400).json({ error: "A record ID is invalid." });
        const body = z.object({ status: z.enum(["AVAILABLE", "MAINTENANCE"]) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        if (body.status === "MAINTENANCE" && await ParkingSession.exists({ slotId, status: "ACTIVE" })) return res.status(409).json({ error: "Slot is currently occupied." });
        const slot = await ParkingSlot.findOneAndUpdate({ _id: slotId, facilityId }, { status: body.status }, { new: true });
        if (!slot) return res.status(404).json({ error: "Parking slot was not found." });
        await writeAudit({ userId: req.user._id, facilityId, action: "SLOT_STATUS_CHANGED", entityType: "PARKING_SLOT", entityId: slotId, details: body, ip: req.ip });
        res.json({ slotId, status: body.status });
    } catch (error) { next(error); }
});

router.get("/:facilityId/pricing", async (req, res, next) => {
    try {
        const { facilityId } = req.params;
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const rules = await PricingRule.find({ facilityId }).sort({ vehicleType: 1 }).lean();
        res.json({ facilityId, pricingRules: rules.map(rule => ({ ...rule, id: rule._id })) });
    } catch (error) { next(error); }
});

router.put("/:facilityId/pricing/:vehicleType", allowRoles("OWNER", "MANAGER"), async (req, res, next) => {
    try {
        const { facilityId } = req.params;
        const vehicleType = z.enum(["CAR", "MOTORCYCLE", "VAN", "TRUCK"]).parse(req.params.vehicleType);
        const body = z.object({ currency: z.string().length(3).transform(value => value.toUpperCase()).default("UGX"), hourlyRate: z.number().nonnegative(), minimumFee: z.number().nonnegative(), maxDailyFee: z.number().positive().nullable().default(null), isActive: z.boolean().default(true) }).parse(req.body);
        if (!(await userCanAccessFacility(req.user._id, facilityId))) return res.status(403).json({ error: "You do not have access to this facility." });
        const rule = await PricingRule.findOneAndUpdate({ facilityId, vehicleType }, body, { upsert: true, new: true, runValidators: true });
        await writeAudit({ userId: req.user._id, facilityId, action: "PRICING_UPDATED", entityType: "PRICING_RULE", entityId: rule._id, details: body, ip: req.ip });
        res.json({ facilityId, vehicleType, ...body });
    } catch (error) { next(error); }
});

export default router;

