import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../src/app.js";
import { calculateFee } from "../src/services/pricing.js";

test("health endpoint reports the API is running", async () => {
    const response = await request(app).get("/api/v1/health");
    assert.equal(response.status, 200);
    assert.equal(response.body.status, "ok");
});

test("the connected ParkFlow browser app opens from the server", async () => {
    const response = await request(app).get("/").expect(200);
    assert.match(response.text, /ParkFlow/);
    assert.match(response.text, /Preview screens/);
});

test("facility API requires a login token", async () => {
    const response = await request(app).get("/api/v1/facilities").expect(401);
    assert.match(response.body.error, /sign in/i);
});

test("login rejects invalid email before reaching the database", async () => {
    const response = await request(app).post("/api/v1/auth/login").send({ email: "bad", password: "pass" });
    assert.equal(response.status, 400);
    assert.match(response.body.error, /check the submitted information/i);
});

test("parking fees round partial hours up and apply the minimum fee", () => {
    const result = calculateFee("2026-12-16T08:00:00Z", "2026-12-16T09:01:00Z", { hourly_rate: 2000, minimum_fee: 1000, currency: "UGX", max_daily_fee: null });
    assert.equal(result.minutes, 61);
    assert.equal(result.amount, 4000);
});

test("parking fee calculation rejects an exit time before entry", () => {
    assert.throws(() => calculateFee("2026-12-16T10:00:00Z", "2026-12-16T09:00:00Z", { hourly_rate: 2000, minimum_fee: 0, currency: "UGX" }), /Invalid session times/);
});

