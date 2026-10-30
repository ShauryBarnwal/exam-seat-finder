import { neon } from "@neondatabase/serverless";

let schemaReady = false;

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL set nahi hai.");
  return neon(url);
}

export async function ensureSchema(sql) {
  if (schemaReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS exam_seats (
      id BIGSERIAL PRIMARY KEY,
      exam_date DATE NOT NULL,
      shift TEXT NOT NULL,
      shift_time TEXT NOT NULL DEFAULT '',
      admission_no TEXT NOT NULL,
      enrollment_no TEXT,
      name TEXT NOT NULL DEFAULT '',
      program TEXT NOT NULL DEFAULT '',
      sem TEXT NOT NULL DEFAULT '',
      sec TEXT NOT NULL DEFAULT '',
      sub_code TEXT NOT NULL DEFAULT '',
      room_no TEXT NOT NULL DEFAULT '',
      seat_no TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
  await sql`CREATE INDEX IF NOT EXISTS exam_seats_admission_idx ON exam_seats (admission_no)`;
  await sql`CREATE INDEX IF NOT EXISTS exam_seats_date_idx ON exam_seats (exam_date)`;
  await sql`
    CREATE TABLE IF NOT EXISTS lookup_rate_limits (
      ip_hash TEXT PRIMARY KEY,
      window_start TIMESTAMPTZ NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 0
    )`;
  schemaReady = true;
}

// Per-IP limit, 10 minute window. College WiFi mein bahut students ek hi IP share karte hain,
// isliye default limit high (200) rakhi hai. Env var RATE_LIMIT se badal sakte ho.
export async function checkRateLimit(sql, ipHash) {
  const limit = Number(process.env.RATE_LIMIT) || 200;
  const rows = await sql`
    INSERT INTO lookup_rate_limits (ip_hash, window_start, request_count)
    VALUES (${ipHash}, NOW(), 1)
    ON CONFLICT (ip_hash) DO UPDATE SET
      window_start = CASE
        WHEN lookup_rate_limits.window_start < NOW() - INTERVAL '10 minutes' THEN NOW()
        ELSE lookup_rate_limits.window_start END,
      request_count = CASE
        WHEN lookup_rate_limits.window_start < NOW() - INTERVAL '10 minutes' THEN 1
        ELSE lookup_rate_limits.request_count + 1 END
    RETURNING request_count`;
  return rows[0].request_count <= limit;
}
