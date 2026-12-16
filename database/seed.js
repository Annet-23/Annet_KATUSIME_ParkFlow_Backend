import "dotenv/config";
import bcrypt from "bcryptjs";
import { connectDatabase, closeDatabase } from "../src/config/database.js";
import { User, Facility, ParkingSlot, Vehicle, PricingRule, ParkingSession, Payment } from "../src/models/index.js";

const name = process.env.SEED_ADMIN_NAME;
const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD;

if (!name || !email || !password || password.startsWith("replace_") || password.length < 12) throw new Error("Set a seed name, email and password of at least 12 characters in .env.");

try {
    await connectDatabase();
    const owner = await User.findOneAndUpdate({ email }, { fullName: name, passwordHash: await bcrypt.hash(password, 12), role: "OWNER", isActive: true }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
    const facility = await Facility.findOneAndUpdate({ name: "City Centre Parking" }, { name: "City Centre Parking", address: "Kampala City Centre", timezone: "Africa/Kampala", isActive: true }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
    await User.updateOne({ _id: owner._id }, { $addToSet: { facilityIds: facility._id } });
    const slotData = [["A01", "CAR"], ["A02", "CAR"], ["A03", "CAR"], ["A04", "VAN"], ["B01", "MOTORCYCLE"], ["B02", "CAR"], ["B03", "CAR"], ["B04", "CAR"], ["C01", "CAR"], ["C02", "CAR"], ["C03", "CAR"], ["C04", "VAN"]];
    const slots = await Promise.all(slotData.map(([slotNumber, vehicleType]) => ParkingSlot.findOneAndUpdate({ facilityId: facility._id, slotNumber }, { facilityId: facility._id, slotNumber, vehicleType, status: "AVAILABLE" }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true })));
    for (const [vehicleType, hourlyRate] of [["CAR", 2000], ["MOTORCYCLE", 1000], ["VAN", 3000], ["TRUCK", 5000]]) await PricingRule.findOneAndUpdate({ facilityId: facility._id, vehicleType }, { facilityId: facility._id, vehicleType, currency: "UGX", hourlyRate, minimumFee: hourlyRate, isActive: true }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
    const samples = [["PF-DEMO-1001", "UAB 123C", "CAR", "A02", 2], ["PF-DEMO-1002", "UAX 456D", "VAN", "A04", 1], ["PF-DEMO-1003", "UBB 789E", "MOTORCYCLE", "B01", 1], ["PF-DEMO-1004", "UAT 234F", "CAR", "C02", 3], ["PF-DEMO-1005", "UAF 890H", "VAN", "C04", 1]];
    for (const [ticketNumber, registrationNumber, vehicleType, slotNumber, hours] of samples) {
        const slot = slots.find(item => item.slotNumber === slotNumber);
        const vehicle = await Vehicle.findOneAndUpdate({ registrationNumber }, { registrationNumber, vehicleType, phoneNumber: "07000000000" }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
        await ParkingSession.updateOne({ ticketNumber }, { $setOnInsert: { ticketNumber, facilityId: facility._id, slotId: slot._id, slotNumber, vehicleId: vehicle._id, registrationNumber, vehicleType, phoneNumber: vehicle.phoneNumber, openedBy: owner._id, status: "ACTIVE", entryTime: new Date(Date.now() - hours * 3600000) } }, { upsert: true });
    }
    console.log("Sample owner, parking facility, 12 slots, pricing rules and active sessions are ready.");
} catch (error) {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
} finally {
    await closeDatabase();
}

