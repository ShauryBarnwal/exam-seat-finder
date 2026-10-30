import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSql, ensureSchema } from "@/lib/db";
import { isValidDate, normalizeAdmission } from "@/lib/text";

export const runtime = "nodejs";
export const maxDuration = 60;

function passwordMatches(candidate, expected) {
  if (!candidate || !expected) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request) {
  try {
    if (!passwordMatches(request.headers.get("x-admin-password") || "", process.env.ADMIN_PASSWORD)) {
      return NextResponse.json({ error: "Incorrect admin password." }, { status: 401 });
    }

    const { examDate, rows, replaceDate } = (await request.json()) || {};
    if (!isValidDate(examDate)) return NextResponse.json({ error: "Exam date must be YYYY-MM-DD." }, { status: 400 });
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) {
      return NextResponse.json({ error: "Send between 1 and 500 rows per request." }, { status: 400 });
    }

    const t = (v, n) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
    const clean = rows.map((r) => ({
      shift: t(r.shift, 30), shift_time: t(r.shift_time, 80),
      admission_no: normalizeAdmission(r.admission_no), enrollment_no: t(r.enrollment_no, 80),
      name: t(r.name, 180), program: t(r.program, 120), sem: t(r.sem, 40), sec: t(r.sec, 40),
      sub_code: t(r.sub_code, 80), room_no: t(r.room_no, 80), seat_no: t(r.seat_no, 40)
    }));
    if (clean.some((r) => !r.admission_no || !r.shift)) {
      return NextResponse.json({ error: "Some rows are missing admission number or shift." }, { status: 400 });
    }

    const sql = getSql();
    await ensureSchema(sql);

    if (replaceDate === true) {
      await sql`DELETE FROM exam_seats WHERE exam_date = ${examDate}`;
      // Free DB chhota rakhne ke liye 60 din se purana data hata do
      await sql`DELETE FROM exam_seats WHERE exam_date < CURRENT_DATE - 60`;
    }

    const flat = [];
    const placeholders = clean.map((r, i) => {
      flat.push(examDate, r.shift, r.shift_time, r.admission_no, r.enrollment_no, r.name,
        r.program, r.sem, r.sec, r.sub_code, r.room_no, r.seat_no);
      const s = i * 12;
      return `(${Array.from({ length: 12 }, (_, k) => `$${s + k + 1}`).join(",")})`;
    }).join(",");

    await sql.query(
      `INSERT INTO exam_seats (exam_date,shift,shift_time,admission_no,enrollment_no,name,program,sem,sec,sub_code,room_no,seat_no) VALUES ${placeholders}`,
      flat
    );
    return NextResponse.json({ ok: true, inserted: clean.length });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Upload failed. Check Vercel logs and DATABASE_URL." }, { status: 500 });
  }
}
