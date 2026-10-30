"use client";

import { useState } from "react";
import { DEVELOPER_NAME, LINKEDIN_URL, FEEDBACK_URL } from "@/lib/config";

function formatDate(value) {
  if (!value) return "Date not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata"
  }).format(new Date(`${String(value).slice(0, 10)}T12:00:00+05:30`));
}

function shiftLabel(exam) {
  return `${exam.shift || "Shift"}${exam.shift_time ? ` (${exam.shift_time})` : ""}`;
}

export default function Home() {
  const [admissionNo, setAdmissionNo] = useState("");
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function search(event) {
    event.preventDefault();
    const clean = admissionNo.replace(/\s+/g, "").toUpperCase();
    if (!clean) return setError("Please enter your admission number.");
    setLoading(true);
    setError("");
    setResults(null);
    try {
      const res = await fetch(`/api/lookup?admissionNo=${encodeURIComponent(clean)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      setResults(data);
    } catch (err) {
      setError(err.message || "Unable to search right now.");
    } finally {
      setLoading(false);
    }
  }

  function searchAgain() {
    setResults(null);
    setError("");
    setAdmissionNo("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const upcoming = results?.upcoming || [];
  const past = results?.past || [];
  const next = upcoming[0];
  const chipSource = next || past[0] || results?.student;

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-icon">🎓</span>
          <span>Exam Seat Finder</span>
        </a>
        <a className="feedback-pill" href={FEEDBACK_URL}>Share Your Feedback ↗</a>
      </header>

      <section className="main-content">
        {!results ? (
          <div className="search-panel">
            <div className="eyebrow"><span className="status-dot" /> EXAM INFORMATION PORTAL</div>
            <h1>Find Your Seat<span className="accent-dot">.</span></h1>
            <p className="intro">Your exam room and seat details, all in one place.</p>
            <form onSubmit={search} className="search-form">
              <label htmlFor="admission">ADMISSION NUMBER</label>
              <input
                id="admission"
                value={admissionNo}
                onChange={(e) => setAdmissionNo(e.target.value)}
                placeholder="e.g. 25SCSE1430***"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck="false"
                maxLength={40}
              />
              <button className="primary-button" type="submit" disabled={loading}>
                {loading ? <><span className="spinner" /> Searching...</> : <>🔍&nbsp; Find My Seat</>}
              </button>
            </form>
            {error && <div className="message error-message" role="alert">{error}</div>}
            <p className="disclaimer">Please verify your examination details against the latest official university notification. Official university instructions prevail in case of discrepancies.</p>
          </div>
        ) : results.found === false ? (
          <div className="search-panel result-empty">
            <div className="empty-icon">🔍</div>
            <h1>No seat found</h1>
            <p className="intro">Check your admission number, or the seating plan may not be uploaded yet.</p>
            <button className="primary-button" onClick={searchAgain}>Search Again</button>
          </div>
        ) : (
          <div className="results-wrap">
            <button className="back-button" onClick={searchAgain}>← Search Again</button>
            <div className="program-chip">
              {chipSource?.program || "Exam details"}{chipSource?.sem ? ` · Sem ${chipSource.sem}` : ""}
            </div>

            <section className="student-card">
              <div className="avatar">🎓</div>
              <div className="student-meta">
                <p className="small-label">STUDENT</p>
                <h2>{results.student?.name || "Student"}</h2>
                <span className="admission-chip">{results.admissionNo}</span>
              </div>
            </section>

            {next ? (
              <section className="exam-card">
                <div className="card-heading">
                  <div>
                    <span className="upcoming-badge">NEXT UPCOMING EXAM</span>
                    <h2>Your next exam</h2>
                  </div>
                  <div className="date-badge">{formatDate(next.exam_date)}</div>
                </div>
                <div className="room-seat-grid">
                  <div className="number-box"><span>ROOM</span><strong>{next.room_no || "—"}</strong></div>
                  <div className="number-box seat-box"><span>SEAT</span><strong>{next.seat_no || "—"}</strong></div>
                </div>
                <div className="detail-row"><span>Course Code</span><strong>{next.sub_code || "—"}</strong></div>
                <div className="detail-row"><span>Date</span><strong>{formatDate(next.exam_date)}</strong></div>
                <div className="detail-row"><span>Shift</span><strong>{shiftLabel(next)}</strong></div>
              </section>
            ) : (
              <div className="message info-message">No upcoming exams found. Check the Past exams section below.</div>
            )}

            {upcoming.length > 1 && (
              <section className="other-exams">
                <h3>Other upcoming exams <span>{upcoming.length - 1}</span></h3>
                {upcoming.slice(1).map((exam, i) => <ExamRow key={i} exam={exam} />)}
              </section>
            )}

            {past.length > 0 && (
              <details className="past-section">
                <summary>Past exams <span className="count-pill">{past.length}</span></summary>
                <div className="past-list">
                  {past.map((exam, i) => <ExamRow key={i} exam={exam} />)}
                </div>
              </details>
            )}
            <p className="disclaimer result-disclaimer">Please verify your examination details against the latest official university notification.</p>
          </div>
        )}
      </section>

      <footer className="footer">
        <div className="developer-card">
          <div>
            <span className="small-label">MADE FOR STUDENTS</span>
            <strong>Developed by {DEVELOPER_NAME}</strong>
          </div>
          <a className="linkedin-button" href={LINKEDIN_URL} target="_blank" rel="noreferrer">LinkedIn ↗</a>
        </div>
        <div className="footer-bottom">
          <span>© 2026 Exam Seat Finder</span>
          <a href="/disclaimer">Disclaimer</a>
        </div>
      </footer>
    </main>
  );
}

function ExamRow({ exam }) {
  return (
    <article className="exam-row">
      <div className="exam-row-top"><strong>{exam.sub_code || "Exam"}</strong><span>{formatDate(exam.exam_date)}</span></div>
      <div className="exam-row-bottom">
        <span>{shiftLabel(exam)}</span>
        <span>Room {exam.room_no || "—"} · Seat {exam.seat_no || "—"}</span>
      </div>
    </article>
  );
}
