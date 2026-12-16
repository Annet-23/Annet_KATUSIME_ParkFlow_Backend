import { AuditLog } from "../models/index.js";

export async function writeAudit({ userId = null, facilityId = null, action, entityType, entityId = null, details = null, ip = null }) {
    await AuditLog.create({ userId, facilityId, action, entityType, entityId: entityId === null ? null : String(entityId), details, ipAddress: ip });
}

