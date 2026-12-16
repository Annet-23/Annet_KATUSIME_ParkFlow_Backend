import { pool } from "../config/database.js";

export async function writeAudit({ userId = null, facilityId = null, action, entityType, entityId = null, details = null, ip = null }) {
    await pool.execute(
        "INSERT INTO audit_logs (user_id,facility_id,action,entity_type,entity_id,details,ip_address) VALUES (?,?,?,?,?,?,?)",
        [userId,facilityId,action,entityType,entityId,details ? JSON.stringify(details) : null,ip]
    );
}
