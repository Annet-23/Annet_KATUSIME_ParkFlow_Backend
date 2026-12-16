import "dotenv/config";
import app from "./app.js";
import { connectDatabase, closeDatabase } from "./config/database.js";

const required = ["MONGODB_URI", "JWT_SECRET"];
const missing = required.filter(key => !process.env[key] || process.env[key].startsWith("replace_"));
if (missing.length) throw new Error(`Missing environment values: ${missing.join(", ")}`);
if (process.env.JWT_SECRET.length < 32) throw new Error("JWT_SECRET must have at least 32 characters.");

const port = Number(process.env.PORT || 3000);
await connectDatabase();
const server = app.listen(port, () => console.log(`ParkFlow API listening on port ${port}`));

async function stop() {
    server.close(async () => {
        await closeDatabase();
        process.exit(0);
    });
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

