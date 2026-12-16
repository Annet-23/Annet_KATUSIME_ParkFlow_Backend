import { Router } from "express";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool, inTransaction } from "../config/database.js";
import { authenticate, allowRoles, userCanAccessFacility } from "../middleware/auth.js";
import { writeAudit } from "../services/audit.js";

const router = Router();
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false });
const loginSchema = z.object({ email: z.string().email().max(190), password: z.string().min(1).max(200) });
const userSchema = z.object({ fullName: z.string().trim().min(2).max(120), email: z.string().email().max(190), password: z.string().min(10).max(200), role: z.enum(["MANAGER","ATTENDANT","CASHIER"]), facilityId: z.number().int().positive() });

router.post("/login", loginLimit, async (req, res, next) => {
    try {
        const body = loginSchema.parse(req.body);
        const [rows] = await pool.execute("SELECT id,full_name,email,password_hash,role,is_active FROM users WHERE email=?", [body.email.toLowerCase()]);
        if (!rows.length || !rows[0].is_active || !(await bcrypt.compare(body.password, rows[0].password_hash))) {
            return res.status(401).json({ error: "Email or password is incorrect." });
        }
        const user = rows[0];
        const token = jwt.sign({ sub: String(user.id), role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "8h", issuer: "parkflow-api", audience: "parkflow-client" });
        await writeAudit({ userId: user.id, action: "LOGIN", entityType: "USER", entityId: user.id, ip: req.ip });
        res.json({ token, user: { id: user.id, fullName: user.full_name, email: user.email, role: user.role } });
    } catch (error) { next(error); }
});

router.get("/me", authenticate, async (req, res, next) => {
    try {
        const [rows] = await pool.execute("SELECT f.id,f.name,f.address FROM facilities f JOIN user_facilities uf ON uf.facility_id=f.id WHERE uf.user_id=? AND f.is_active=TRUE ORDER BY f.name", [req.user.id]);
        res.json({ user: { id: req.user.id, fullName: req.user.full_name, email: req.user.email, role: req.user.role }, facilities: rows });
    } catch (error) { next(error); }
});

router.post("/users", authenticate, allowRoles("OWNER","MANAGER"), async (req, res, next) => {
    try {
        const body = userSchema.parse(req.body);
        if (req.user.role !== "OWNER" && !(await userCanAccessFacility(req.user.id, body.facilityId))) return res.status(403).json({ error: "You cannot assign users to that facility." });
        const hash = await bcrypt.hash(body.password, 12);
        const result = await inTransaction(async connection => {
            const [userResult] = await connection.execute("INSERT INTO users (full_name,email,password_hash,role) VALUES (?,?,?,?)", [body.fullName, body.email.toLowerCase(), hash, body.role]);
            await connection.execute("INSERT INTO user_facilities (user_id,facility_id) VALUES (?,?)", [userResult.insertId, body.facilityId]);
            return userResult.insertId;
        });
        await writeAudit({ userId: req.user.id, facilityId: body.facilityId, action: "USER_CREATED", entityType: "USER", entityId: result, ip: req.ip });
        res.status(201).json({ id: result, fullName: body.fullName, email: body.email.toLowerCase(), role: body.role, facilityId: body.facilityId });
    } catch (error) { next(error); }
});

export default router;

