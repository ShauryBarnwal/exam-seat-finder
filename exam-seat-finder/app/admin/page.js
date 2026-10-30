"use client";

import { useState } from "react";
import * as XLSX from "xlsx";

const CHUNK = 500;
const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const norm = (v) => clean(v).toUpperCase();

const MONTHS = { JAN:"01", JANUARY:"01", FEB:"02", FEBRUARY:"02", MAR:"03", MARCH:"03", APR:"04", APRIL:"04",
  MAY:"05", JUN:"06", JUNE:"06", JUL:"07", JULY:"07", AUG:"08", AUGUST:"08", SEP:"09", SEPT:"09", SEPTEMBER:"09",
  OCT:"10", OCTOBER:"10", NOV:"11", NOVEMBER:"11", DEC:"12", DECEMBER:"12" };

// "Date of Exam: 23rd OCTOBER 2026" -> "2026-10-23"
function dateFromText(text) {
  const m = text.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(20\d{2})/i);
  if (!m) return "";
  const mm = MONTHS[m[2].toUpperCase()];
  return mm ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : "";
}

// "09.30 AM - 11.00 PM" -> "09:30 AM - 11:00 AM" (source mein PM typo ko fix karta hai)
function shiftTimeFromText(text) {
  const m = text.match(/(\d{1,2})(?:[.:](\d{2}))?\s*(AM|PM)\s*[-–to]+\s*(\d{1,2})(?:[.:](\d{2}))?\s*(AM|PM)/i);
  if (!m) return "";
  const sh = Number(m[1]);
  const eh = Number(m[4]);
  const sAp = m[3].toUpperCase();
  let eAp = m[6].toUpperCase();
  // Subah shuru hone wala exam jo 9-11 baje "PM" pe khatam ho raha ho, wo typo hai
  if (sAp === "AM" && eAp === "PM" && eh >= 9 && eh <= 11 && sh < eh) eAp = "AM";
  const f = (h, mi) => `${String(h).padStart(2, "0")}:${mi || "00"}`;
  return `${f(sh, m[2])} ${sAp} - ${f(eh, m[5])} ${eAp}`;
}

function parseWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: "array" });
  const rows = [];
  const counts = {};
  const duplicates = [];
  let detectedDate = "";

  wb.SheetNames.forEach((sheetName, sheetIndex) => {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "", raw: false });
    const headerIndex = grid.findIndex((r) => r.some((c) => /^ADMISSION NO\.?$/.test(norm(c))));
    if (headerIndex < 0) return;

    const topText = grid.slice(0, headerIndex).flat().map(clean).filter(Boolean).join(" ");
    detectedDate = detectedDate || dateFromText(topText);
    const time = shiftTimeFromText(topText);
    const sm = `${sheetName} ${topText}`.match(/SHIFT\s*[- ]?\s*([1-9])/i);
    const shift = sm ? `Shift ${sm[1]}` : `Shift ${sheetIndex + 1}`;

    const headers = grid[headerIndex].map((h) => norm(h).replace(/\./g, "").trim());
    const find = (name) => {
      const i = headers.indexOf(name);
      if (i < 0) throw new Error(`Sheet "${sheetName}" mein column "${name}" nahi mila.`);
      return i;
    };
    const col = {
      adm: find("ADMISSION NO"), enr: headers.indexOf("ENROLLMENT NO"), name: find("NAME"),
      program: find("PROGRAM"), sem: find("SEM"), sec: headers.indexOf("SEC"),
      sub: find("SUB CODE"), room: find("ROOM NO"), seat: find("SEAT NO")
    };
    const get = (row, i) => (i < 0 ? "" : clean(row[i]));

    const seen = new Set();
    let count = 0;
    for (const row of grid.slice(headerIndex + 1)) {
      const adm = norm(row[col.adm]).replace(/\s+/g, "");
      if (!adm) continue;
      if (seen.has(adm)) duplicates.push(`${shift}: ${adm}`);
      seen.add(adm);
      rows.push({
        shift, shift_time: time, admission_no: adm, enrollment_no: get(row, col.enr),
        name: get(row, col.name), program: get(row, col.program), sem: get(row, col.sem),
        sec: get(row, col.sec), sub_code: get(row, col.sub), room_no: get(row, col.room), seat_no: get(row, col.seat)
      });
      count++;
    }
    counts[shift] = (counts[shift] || 0) + count;
  });

  if (!rows.length) throw new Error("Koi student row nahi mili. Check karo ki sheet mein 'Admission No.' wali header row hai.");
  return { rows, counts, duplicates, detectedDate };
}

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [preview, setPreview] = useState(null);
  const [examDate, setExamDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function inspect(file) {
    setPreview(null); setMessage(""); setError("");
    if (!file) return;
    try {
      const parsed = parseWorkbook(await file.arrayBuffer());
      setPreview(parsed);
      setExamDate(parsed.detectedDate);
      if (!parsed.detectedDate) setError("Date auto detect nahi hui. Neeche se date khud choose karo.");
    } catch (e) {
      setError(e.message || "Could not read this file.");
    }
  }

  async function upload() {
    if (!password) return setError("Admin password daalo.");
    if (!preview || !examDate) return setError("File choose karo aur exam date confirm karo.");
    setBusy(true); setError(""); setMessage("");
    try {
      const rows = preview.rows;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const res = await fetch("/api/admin/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-admin-password": password },
          body: JSON.stringify({ examDate, replaceDate: i === 0, rows: rows.slice(i, i + CHUNK) })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Upload failed at row ${i + 1}.`);
        setMessage(`Uploading... ${Math.min(i + CHUNK, rows.length)} / ${rows.length}`);
      }
      setMessage(`Done! ${rows.length.toLocaleString("en-IN")} rows uploaded for ${examDate}.`);
    } catch (e) {
      setError((e.message || "Upload failed.") + " Dobara upload karoge to us date ka data replace ho jayega.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <p className="small-label">DAILY UPLOAD</p>
        <h1>Upload seating plan</h1>
        <p>WhatsApp wali .xls file yahan upload karo.</p>
      </div>
      <div className="admin-card">
        <label className="admin-label" htmlFor="pw">ADMIN PASSWORD</label>
        <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Admin password" />

        <label className="admin-label" htmlFor="file">SEATING PLAN (.XLS / .XLSX)</label>
        <input id="file" type="file" accept=".xls,.xlsx" onChange={(e) => inspect(e.target.files?.[0] || null)} />

        {preview && (
          <div className="preview-box">
            <h2>Preview</h2>
            <label className="admin-label" htmlFor="date">EXAM DATE (UPLOAD SE PEHLE CHECK KARO)</label>
            <input id="date" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            <p><strong>{preview.rows.length.toLocaleString("en-IN")}</strong> student rows mili</p>
            <div className="shift-counts">
              {Object.entries(preview.counts).map(([s, c]) => (
                <span key={s}>{s}: <strong>{c.toLocaleString("en-IN")}</strong></span>
              ))}
            </div>
            {preview.rows[0]?.shift_time && <p className="muted">Shift timing example: {preview.rows[0].shift} = {preview.rows[0].shift_time}</p>}
            {preview.duplicates.length > 0 && (
              <p className="warning">{preview.duplicates.length} admission numbers ek hi shift mein repeat hain (source file ki galti ho sakti hai). Upload phir bhi chalega.</p>
            )}
          </div>
        )}

        {error && <p className="admin-error" role="alert">{error}</p>}
        {message && <p className="admin-success" role="status">{message}</p>}
        <button className="primary-button" disabled={busy || !preview} onClick={upload}>
          {busy ? "Uploading... tab band mat karo" : "Upload seating plan"}
        </button>
        <p className="muted">Same date dobara upload karne par us date ka purana data replace ho jata hai.</p>
      </div>
    </section>
  );
}
