import jwt from "jsonwebtoken";
import { User } from "../models/index.js";

export async function authenticate(req, res, next) {
    try {
        const header = req.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7) : "";
        if (!token) return res.status(401).json({ error: "Sign in is required." });
        const data = jwt.verify(token, process.env.JWT_SECRET, { issuer: "parkflow-api", audience: "parkflow-client" });
        const user = await User.findById(data.sub).lean();
        if (!user || !user.isActive) return res.status(401).json({ error: "Account is unavailable." });
        req.user = user;
        next();
    } catch (error) {
        if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") return res.status(401).json({ error: "Your login has expired. Sign in again." });
        next(error);
    }
}

export function allowRoles(...roles) {
    return function(req, res, next) {
        if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: "You do not have permission for this action." });
        next();
    };
}

export async function userCanAccessFacility(userId, facilityId) {
    const user = await User.exists({ _id: userId, facilityIds: facilityId });
    return Boolean(user);
}

