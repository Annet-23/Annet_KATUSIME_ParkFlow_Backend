import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase, closeDatabase } from "../src/config/database.js";

try {
    await connectDatabase();
    console.log(`Connected to MongoDB ${mongoose.version} database ${mongoose.connection.name} at ${mongoose.connection.host}:${mongoose.connection.port}`);
} catch (error) {
    console.error("Database check failed:", error.message);
    process.exitCode = 1;
} finally {
    await closeDatabase();
}

