import mongoose from "mongoose";

const { Schema, model } = mongoose;
const roles = ["OWNER", "MANAGER", "ATTENDANT", "CASHIER"];
const vehicleTypes = ["CAR", "MOTORCYCLE", "VAN", "TRUCK"];

const userSchema = new Schema({ fullName: { type: String, required: true, trim: true, maxlength: 120 }, email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 190 }, passwordHash: { type: String, required: true }, role: { type: String, enum: roles, default: "ATTENDANT" }, facilityIds: [{ type: Schema.Types.ObjectId, ref: "Facility" }], isActive: { type: Boolean, default: true } }, { timestamps: true });
const facilitySchema = new Schema({ name: { type: String, required: true, trim: true, maxlength: 140 }, address: { type: String, required: true, trim: true, maxlength: 255 }, timezone: { type: String, default: "Africa/Kampala" }, isActive: { type: Boolean, default: true } }, { timestamps: true });
const slotSchema = new Schema({ facilityId: { type: Schema.Types.ObjectId, ref: "Facility", required: true, index: true }, slotNumber: { type: String, required: true, uppercase: true, trim: true, maxlength: 20 }, vehicleType: { type: String, enum: vehicleTypes, required: true }, status: { type: String, enum: ["AVAILABLE", "MAINTENANCE"], default: "AVAILABLE" } }, { timestamps: true });
slotSchema.index({ facilityId: 1, slotNumber: 1 }, { unique: true });
const vehicleSchema = new Schema({ registrationNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 }, vehicleType: { type: String, enum: vehicleTypes, required: true }, phoneNumber: String, photoReference: String }, { timestamps: true });
const pricingSchema = new Schema({ facilityId: { type: Schema.Types.ObjectId, ref: "Facility", required: true }, vehicleType: { type: String, enum: vehicleTypes, required: true }, currency: { type: String, default: "UGX", uppercase: true, minlength: 3, maxlength: 3 }, hourlyRate: { type: Number, required: true, min: 0 }, minimumFee: { type: Number, default: 0, min: 0 }, maxDailyFee: { type: Number, default: null, min: 0 }, isActive: { type: Boolean, default: true } }, { timestamps: true });
pricingSchema.index({ facilityId: 1, vehicleType: 1 }, { unique: true });
const sessionSchema = new Schema({ ticketNumber: { type: String, required: true, unique: true }, facilityId: { type: Schema.Types.ObjectId, ref: "Facility", required: true, index: true }, slotId: { type: Schema.Types.ObjectId, ref: "ParkingSlot", required: true }, slotNumber: { type: String, required: true }, vehicleId: { type: Schema.Types.ObjectId, ref: "Vehicle", required: true }, registrationNumber: { type: String, required: true, uppercase: true }, vehicleType: { type: String, enum: vehicleTypes, required: true }, phoneNumber: String, photoReference: String, openedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, closedBy: { type: Schema.Types.ObjectId, ref: "User", default: null }, status: { type: String, enum: ["ACTIVE", "COMPLETED", "CANCELLED"], default: "ACTIVE" }, entryTime: { type: Date, required: true }, exitTime: { type: Date, default: null }, durationMinutes: { type: Number, default: null }, totalFee: { type: Number, default: null }, currency: { type: String, default: null } }, { timestamps: true });
sessionSchema.index({ slotId: 1 }, { unique: true, partialFilterExpression: { status: "ACTIVE" } });
sessionSchema.index({ registrationNumber: 1 }, { unique: true, partialFilterExpression: { status: "ACTIVE" } });
sessionSchema.index({ facilityId: 1, status: 1, entryTime: -1 });
const paymentSchema = new Schema({ sessionId: { type: Schema.Types.ObjectId, ref: "ParkingSession", required: true }, facilityId: { type: Schema.Types.ObjectId, ref: "Facility", required: true, index: true }, receivedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }, idempotencyKey: { type: String, required: true, unique: true, maxlength: 80 }, reference: { type: String, required: true, unique: true }, method: { type: String, enum: ["CASH", "MOBILE_MONEY"], required: true }, provider: { type: String, enum: ["MTN", "AIRTEL", "NONE"], default: "NONE" }, amount: { type: Number, required: true, min: 0 }, currency: { type: String, required: true, minlength: 3, maxlength: 3 }, status: { type: String, enum: ["PENDING", "SUCCESS", "FAILED", "VOIDED"], required: true }, simulatedResult: { type: String, enum: ["SUCCESS", "FAILED", "PENDING", null], default: null } }, { timestamps: true });
paymentSchema.index({ facilityId:  1, createdAt: -1, status: 1 });
paymentSchema.index({ sessionId: 1 }, { unique: true, partialFilterExpression: { status: "SUCCESS" } });
const auditSchema = new Schema({ userId: { type: Schema.Types.ObjectId, ref: "User", default: null }, facilityId: { type: Schema.Types.ObjectId, ref: "Facility", default: null }, action: { type: String, required: true, maxlength: 80 }, entityType: { type: String, required: true, maxlength: 60 }, entityId: { type: String, default: null, maxlength: 80 }, details: { type: Schema.Types.Mixed, default: null }, ipAddress: { type: String, default: null } }, { timestamps: true });
auditSchema.index({ facilityId: 1, createdAt: -1 });

export const User = mongoose.models.User || model("User", userSchema);
export const Facility = mongoose.models.Facility || model("Facility", facilitySchema);
export const ParkingSlot = mongoose.models.ParkingSlot || model("ParkingSlot", slotSchema);
export const Vehicle = mongoose.models.Vehicle || model("Vehicle", vehicleSchema);
export const PricingRule = mongoose.models.PricingRule || model("PricingRule", pricingSchema);
export const ParkingSession = mongoose.models.ParkingSession || model("ParkingSession", sessionSchema);
export const Payment = mongoose.models.Payment || model("Payment", paymentSchema);
export const AuditLog = mongoose.models.AuditLog || model("AuditLog", auditSchema);
export { vehicleTypes, roles };

