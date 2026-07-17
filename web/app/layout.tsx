import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AirAsia — Book a Flight",
  description: "AirAsia flight-booking demo (Gemini CLI training labs)",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <a href="/" className="brand">
            <span className="brand-mark">AirAsia</span>
          </a>
        </header>
        <main className="site-main">{children}</main>
        <footer className="site-footer">
          <p>AirAsia Gemini CLI training demo — not a real booking site.</p>
        </footer>
      </body>
    </html>
  );
}
