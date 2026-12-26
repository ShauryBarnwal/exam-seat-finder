import * as XLSX from "xlsx";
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

export function parseWorkbook(buffer) {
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

