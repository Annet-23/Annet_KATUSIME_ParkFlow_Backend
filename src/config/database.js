import mongoose from "mongoose";

export async function connectDatabase() {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    return mongoose.connection;
}

export async function closeDatabase() {
    await mongoose.disconnect();
}

export function databaseReady() {
    return mongoose.connection.readyState === 1;
}

