import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { fileURLToPath } from "node:url";
import { databaseReady } from "./config/database.js";
import authRoutes from "./routes/auth.js";
import facilityRoutes from "./routes/facilities.js";
import operationRoutes from "./routes/operations.js";
import reportRoutes from "./routes/reports.js";
import { notFound, errorHandler } from "./middleware/errors.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") || false, credentials: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-7", legacyHeaders: false }));

app.get("/api/v1/health", (req, res) => res.json({ status: "ok", service: "ParkFlow API", time: new Date().toISOString() }));
app.get("/api/v1/ready", async (req, res, next) => {
    try {
        if (!databaseReady()) return res.status(503).json({ status: "not-ready", database: "disconnected" });
        res.json({ status: "ready", database: "connected" });
    } catch (error) { next(error); }
});
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/facilities", facilityRoutes);
app.use("/api/v1", operationRoutes);
app.use("/api/v1/reports", reportRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;


