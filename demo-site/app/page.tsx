// Landing page of the isolated demo: three portals, sample data only.
const card: React.CSSProperties = { display: "block", background: "#fff", borderRadius: 18, padding: "18px 20px", marginTop: 12, textDecoration: "none", color: "#1D1D1F", boxShadow: "0 1px 2px rgba(0,0,0,.04), 0 4px 16px rgba(0,0,0,.04)" };
export default function DemoIndex() {
  return (
    <main style={{ minHeight: "100vh", background: "#F5F5F7", fontFamily: "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif", padding: "max(24px, env(safe-area-inset-top)) 16px 32px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <h1 style={{ fontSize: 34, letterSpacing: "-0.025em", margin: "16px 0 4px" }}>QuoteMaister 2.0</h1>
        <p style={{ color: "#6E6E73", margin: 0 }}>Design preview · sample data only · nothing here is connected to a real account.</p>
        <a style={card} href="/v2/"><b style={{ fontSize: 19 }}>Owner Portal</b><br /><span style={{ color: "#6E6E73" }}>Home, projects, estimates, clients, finances</span></a>
        <a style={card} href="/v2/worker/"><b style={{ fontSize: 19 }}>Worker Portal</b><br /><span style={{ color: "#6E6E73" }}>Shift timer, jobs, hours, receipts</span></a>
        <a style={card} href="/v2/client/"><b style={{ fontSize: 19 }}>Client Portal</b><br /><span style={{ color: "#6E6E73" }}>Project overview, documents, payments, photos</span></a>
        <p style={{ color: "#8E8E93", fontSize: 13, marginTop: 20 }}>English · Українська · Polski · Español — each portal has its own language setting.</p>
      </div>
    </main>
  );
}
