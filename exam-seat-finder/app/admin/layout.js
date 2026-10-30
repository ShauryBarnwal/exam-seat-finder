import Link from "next/link";

export const metadata = { title: "Admin | Exam Seat Finder", robots: { index: false, follow: false } };

export default function AdminLayout({ children }) {
  return (
    <main className="admin-shell">
      <header className="admin-top">
        <Link href="/" className="brand"><span className="brand-icon">🎓</span><span>Exam Seat Finder</span></Link>
        <span className="admin-tag">ADMIN</span>
      </header>
      {children}
    </main>
  );
}
