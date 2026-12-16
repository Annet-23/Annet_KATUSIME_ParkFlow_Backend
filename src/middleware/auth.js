import jwt from "jsonwebtoken";
import { pool } from "../config/database.js";

export async function authenticate(req, res, next) {
    try {
        const header = req.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7) : "";
        if (!token) return res.status(401).json({ error: "Sign in is required." });
        const data = jwt.verify(token, process.env.JWT_SECRET, { issuer: "parkflow-api", audience: "parkflow-client" });
        const [users] = await pool.execute(
            "SELECT id, full_name, email, role, is_active FROM users WHERE id = ?",
            [data.sub]
        );
        if (!users.length || !users[0].is_active) return res.status(401).json({ error: "Account is unavailable." });
        req.user = users[0];
        next();
    } catch (error) {
        if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
            return res.status(401).json({ error: "Your login has expired. Sign in again." });
        }
        next(error);
    }
}

export function allowRoles(...roles) {
    return function(req, res, next) {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({ error: "You do not have permission for this action." });
        }
        next();
    };
}

export async function userCanAccessFacility(userId, facilityId) {
    const [rows] = await pool.execute(
        "SELECT 1 FROM user_facilities WHERE user_id = ? AND facility_id = ? LIMIT 1",
        [userId, facilityId]
    );
    return rows.length > 0;
}

