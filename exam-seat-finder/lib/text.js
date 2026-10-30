import { createHash } from "node:crypto";

// "25scse 1430424 " -> "25SCSE1430424"
export function normalizeAdmission(value) {
  return String(value ?? "").trim().replace(/\s+/g, "").toUpperCase();
}

export function hashIp(value) {
  const secret = process.env.ADMIN_PASSWORD || "local-rate-limit-secret";
  return createHash("sha256").update(`${secret}:${value}`).digest("hex");
}

export function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}
