import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool, inTransaction } from "../src/config/database.js";

const name = process.env.SEED_ADMIN_NAME;
const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD;

if (!name || !email || !password || password.startsWith("replace_") || password.length < 12) {
    console.error("Set a seed name, email and password of at least 12 characters in .env.");
    process.exit(1);
}

const slots = [
    ["A01", "CAR", "AVAILABLE"], ["A02", "CAR", "OCCUPIED"], ["A03", "CAR", "AVAILABLE"], ["A04", "VAN", "OCCUPIED"],
    ["B01", "MOTORCYCLE", "OCCUPIED"], ["B02", "CAR", "AVAILABLE"], ["B03", "CAR", "AVAILABLE"], ["B04", "CAR", "AVAILABLE"],
    ["C01", "CAR", "AVAILABLE"], ["C02", "CAR", "OCCUPIED"], ["C03", "CAR", "AVAILABLE"], ["C04", "VAN", "OCCUPIED"]
];
const samples = [
    { ticket: "PF-DEMO-1001", plate: "UAB 123C", type: "CAR", slot: "A02", hours: 2 },
    { ticket: "PF-DEMO-1002", plate: "UAX 456D", type: "VAN", slot: "A04", hours: 1 },
    { ticket: "PF-DEMO-1003", plate: "UBB 789E", type: "MOTORCYCLE", slot: "B01", hours: 1 },
    { ticket: "PF-DEMO-1004", plate: "UAT 234F", type: "CAR", slot: "C02", hours: 3 },
    { ticket: "PF-DEMO-1005", plate: "UAF 890H", type: "VAN", slot: "C04", hours: 1 }
];

try {
    await inTransaction(async connection => {
        const hash = await bcrypt.hash(password, 12);
        await connection.execute("INSERT INTO users (full_name,email,password_hash,role) VALUES (?,?,?,'OWNER') ON DUPLICATE KEY UPDATE full_name=VALUES(full_name),password_hash=VALUES(password_hash),role='OWNER',is_active=TRUE", [name,email,hash]);
        const [[facility]] = await connection.execute("SELECT id FROM facilities WHERE name=? LIMIT 1", ["City Centre Parking"]);
        let facilityId = facility?.id;
        if (!facilityId) {
            const [result] = await connection.execute("INSERT INTO facilities (name,address) VALUES (?,?)", ["City Centre Parking","Kampala City Centre"]);
            facilityId = result.insertId;
        }
        const [[owner]] = await connection.execute("SELECT id FROM users WHERE email=?", [email]);
        await connection.execute("INSERT IGNORE INTO user_facilities (user_id,facility_id) VALUES (?,?)", [owner.id,facilityId]);
        for (const [number,type,status] of slots) {
            await connection.execute("INSERT INTO parking_slots (facility_id,slot_number,vehicle_type,status) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE vehicle_type=VALUES(vehicle_type),status=VALUES(status)", [facilityId,number,type,status]);
        }
        const rates = [["CAR",2000],["MOTORCYCLE",1000],["VAN",3000],["TRUCK",5000]];
        for (const [type,rate] of rates) {
            await connection.execute("INSERT INTO pricing_rules (facility_id,vehicle_type,hourly_rate,minimum_fee) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE hourly_rate=VALUES(hourly_rate),minimum_fee=VALUES(minimum_fee),is_active=TRUE", [facilityId,type,rate,rate]);
        }
        for (const sample of samples) {
            await connection.execute("INSERT INTO vehicles (registration_number,vehicle_type,phone_number) VALUES (?,?,?) ON DUPLICATE KEY UPDATE vehicle_type=VALUES(vehicle_type)", [sample.plate,sample.type,"07000000000"]);
            const [[vehicle]] = await connection.execute("SELECT id FROM vehicles WHERE registration_number=?", [sample.plate]);
            const [[slot]] = await connection.execute("SELECT id FROM parking_slots WHERE facility_id=? AND slot_number=?", [facilityId,sample.slot]);
            const [[found]] = await connection.execute("SELECT id FROM parking_sessions WHERE ticket_number=?", [sample.ticket]);
            if (!found) {
                const entryTime = new Date(Date.now() - sample.hours * 60 * 60 * 1000);
                await connection.execute("INSERT INTO parking_sessions (ticket_number,facility_id,slot_id,vehicle_id,opened_by,status,entry_time) VALUES (?,?,?,?,?,'ACTIVE',?)", [sample.ticket,facilityId,slot.id,vehicle.id,owner.id,entryTime]);
            }
        }
        await connection.execute("INSERT INTO vehicles (registration_number,vehicle_type,phone_number) VALUES ('UAZ 111A','CAR','07001112222') ON DUPLICATE KEY UPDATE vehicle_type='CAR'");
        const [[doneVehicle]] = await connection.execute("SELECT id FROM vehicles WHERE registration_number='UAZ 111A'");
        const [[doneSlot]] = await connection.execute("SELECT id FROM parking_slots WHERE facility_id=? AND slot_number='C03'", [facilityId]);
        const [[doneSession]] = await connection.execute("SELECT id FROM parking_sessions WHERE ticket_number='PF-DEMO-DONE'");
        if (!doneSession) {
            const entryTime = new Date(Date.now() - 3 * 60 * 60 * 1000);
            const exitTime = new Date(Date.now() - 60 * 60 * 1000);
            const [session] = await connection.execute("INSERT INTO parking_sessions (ticket_number,facility_id,slot_id,vehicle_id,opened_by,closed_by,status,entry_time,exit_time,duration_minutes,total_fee,currency) VALUES ('PF-DEMO-DONE',?,?,?,?,?,'COMPLETED',?,?,120,4000,'UGX')", [facilityId,doneSlot.id,doneVehicle.id,owner.id,owner.id,entryTime,exitTime]);
            await connection.execute("INSERT INTO payments (session_id,facility_id,received_by,idempotency_key,reference,method,provider,amount,currency,status) VALUES (?,? ,?,'SEED-DEMO-PAYMENT','PAY-DEMO-1001','MOBILE_MONEY','MTN',4000,'UGX','SUCCESS')", [session.insertId,facilityId,owner.id]);
        }
    });
    console.log("Sample owner, facility, slots, pricing, active sessions and payment history are ready.");
} catch (error) {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}
