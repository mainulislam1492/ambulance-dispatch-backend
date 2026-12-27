import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_TRANSITIONS, assertTransition, canTransition } from "../app/utils/statusMachine";
import { haversineKm } from "../app/utils/haversine";
import { computePriority, generateTrackingCode, normalisePhone, TRACKING_CODE_REGEX } from "../app/module/emergency/emergency.helpers";
import { compatibleAmbulanceTypes, servableRequirements } from "../app/module/dispatch/dispatch.constants";

test("state machine: happy path is allowed end to end", () => {
  const path = ["REQUESTED", "ASSIGNED", "EN_ROUTE", "ARRIVED", "PICKED_UP", "AT_HOSPITAL", "COMPLETED"] as const;
  for (let i = 0; i < path.length - 1; i++) assert.ok(canTransition(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`);
});

test("state machine: skipping steps and leaving terminal states is rejected", () => {
  assert.throws(() => assertTransition("ASSIGNED", "PICKED_UP"), /Illegal status transition/);
  assert.throws(() => assertTransition("PICKED_UP", "CANCELLED"));
  assert.throws(() => assertTransition("COMPLETED", "REQUESTED"));
  assert.throws(() => assertTransition("CANCELLED", "REQUESTED"));
  assert.equal(ALLOWED_TRANSITIONS.COMPLETED.length, 0);
});

test("haversine: known distances", () => {
  assert.equal(haversineKm(22.35, 91.8, 22.35, 91.8), 0);
  const d = haversineKm(23.8103, 90.4125, 22.3569, 91.7832); // Dhaka -> Chattogram, ~215 km
  assert.ok(d > 205 && d < 225, String(d));
});

test("priority: patient count raises priority but never above CRITICAL", () => {
  assert.deepEqual(computePriority("LOW", 1), { priority: "LOW", priorityScore: 1 });
  assert.deepEqual(computePriority("MEDIUM", 5), { priority: "HIGH", priorityScore: 3 });
  assert.deepEqual(computePriority("MEDIUM", 12), { priority: "CRITICAL", priorityScore: 4 });
  assert.deepEqual(computePriority("CRITICAL", 20), { priority: "CRITICAL", priorityScore: 4 });
});

test("tracking codes: format, alphabet and uniqueness", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    const c = generateTrackingCode();
    assert.match(c, TRACKING_CODE_REGEX);
    seen.add(c);
  }
  assert.equal(seen.size, 5000);
});

test("phone normalisation", () => {
  assert.equal(normalisePhone("+8801712345678"), "01712345678");
  assert.equal(normalisePhone("01712345678"), "01712345678");
});

test("ambulance type compatibility", () => {
  assert.deepEqual(compatibleAmbulanceTypes("ALS"), ["ALS"]);
  assert.deepEqual(compatibleAmbulanceTypes("BLS"), ["BLS", "ALS"]);
  assert.deepEqual(compatibleAmbulanceTypes("NEONATAL"), ["NEONATAL"]);
  assert.ok(!compatibleAmbulanceTypes(null).includes("NEONATAL"));
  assert.ok(servableRequirements("ALS").includes("BLS") && !servableRequirements("BLS").includes("ALS"));
});
