import { NextResponse } from "next/server";
import { getSql, ensureSchema, checkRateLimit } from "@/lib/db";
import { normalizeAdmission, hashIp } from "@/lib/text";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request) {
  try {
    const admissionNo = normalizeAdmission(request.nextUrl.searchParams.get("admissionNo"));
    if (admissionNo.length < 5 || admissionNo.length > 40) {
      return NextResponse.json({ error: "Please enter a valid admission number." }, { status: 400 });
    }

    const forwarded = request.headers.get("x-forwarded-for");
    const ip = (forwarded?.split(",")[0] || request.headers.get("x-real-ip") || "unknown").trim();

    const sql = getSql();
    await ensureSchema(sql);

    if (!(await checkRateLimit(sql, hashIp(ip)))) {
      return NextResponse.json(
        { error: "Too many searches. Please wait 10 minutes and try again." },
        { status: 429, headers: { ...NO_STORE, "Retry-After": "600" } }
      );
    }

    // Sirf zaroori columns. enrollment_no kabhi return nahi hota.
    const rows = await sql`
      SELECT exam_date::text AS exam_date, shift, shift_time,
             name, program, sem, sub_code, room_no, seat_no
      FROM exam_seats
      WHERE admission_no = ${admissionNo}
      ORDER BY exam_date ASC, shift ASC
      LIMIT 40`;

    if (!rows.length) {
      return NextResponse.json({ found: false }, { headers: NO_STORE });
    }

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(new Date());

    const upcoming = rows.filter((r) => r.exam_date >= today);
    const past = rows.filter((r) => r.exam_date < today).reverse(); // latest past pehle

    return NextResponse.json({
      found: true,
      admissionNo,
      student: { name: rows[0].name, program: rows[0].program, sem: rows[0].sem },
      upcoming,
      past
    }, { headers: NO_STORE });
  } catch (error) {
    console.error("Lookup error:", error);
    return NextResponse.json({ error: "Service is temporarily unavailable. Please try again." }, { status: 500 });
  }
}
