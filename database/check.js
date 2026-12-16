import "dotenv/config";
import { pool } from "../src/config/database.js";
try {
    const [rows] = await pool.query("SELECT VERSION() AS mysqlVersion, DATABASE() AS databaseName");
    console.log(`Connected to ${rows[0].databaseName} on MySQL ${rows[0].mysqlVersion}`);
} catch (error) {
    console.error("Database check failed:", error.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}
