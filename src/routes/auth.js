import { Router } from "express";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { Facility, User } from "../models/index.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";

const router = Router();
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const loginSchema = z.object({ email: z.string().email().max(190), password: z.string().min(1).max(200) });
const userSchema = z.object({ fullName: z.string().trim().min(2).max(120), email: z.string().email().max(190), password: z.string().min(10).max(200), role: z.enum(["MANAGER", "ATTENDANT", "CASHIER"]), facilityId: z.string().regex(/^[a-f\d]{24}$/i) });

router.post("/login", loginLimit, async (req, res, next) => {
    try {
        const body = loginSchema.parse(req.body);
        const user = await User.findOne({ email: body.email.toLowerCase() });
        if (!user || !user.isActive || !(await bcrypt.compare(body.password, user.passwordHash))) return res.status(401).json({ error: "Email or password is incorrect." });
        const token = jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "8h", issuer: "parkflow-api", audience: "parkflow-client" });
        await writeAudit({ userId: user._id, action: "LOGIN", entityType: "USER", entityId: user._id, ip: req.ip });
        res.json({ token, user: { id: user._id, fullName: user.fullName, email: user.email, role: user.role } });
    } catch (error) { next(error); }
});

router.get("/me", authenticate, async (req, res, next) => {
    try {
        const facilities = await Facility.find({ _id: { $in: req.user.facilityIds }, isActive: true }).sort({ name: 1 }).select("name address timezone").lean();
        res.json({ user: { id: req.user._id, fullName: req.user.fullName, email: req.user.email, role: req.user.role }, facilities: facilities.map(f => ({ ...f, id: f._id })) });
    } catch (error) { next(error); }
});

router.post("/users", authenticate, allowRoles("OWNER", "MANAGER"), async (req, res, next) => {
    try {
        const body = userSchema.parse(req.body);
        const facility = await Facility.findById(body.facilityId);
        if (!facility) return res.status(404).json({ error: "Facility was not found." });
        if (req.user.role !== "OWNER" && !(await userCanAccessFacility(req.user._id, body.facilityId))) return res.status(403).json({ error: "You cannot assign users to that facility." });
        const user = await User.create({ fullName: body.fullName, email: body.email.toLowerCase(), passwordHash: await bcrypt.hash(body.password, 12), role: body.role, facilityIds: [facility._id] });
        await writeAudit({ userId: req.user._id, facilityId: facility._id, action: "USER_CREATED", entityType: "USER", entityId: user._id, ip: req.ip });
        res.status(201).json({ id: user._id, fullName: user.fullName, email: user.email, role: user.role, facilityId: facility._id });
    } catch (error) { next(error); }
});

export default router;

