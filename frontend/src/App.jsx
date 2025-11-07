import { useEffect, useMemo, useRef, useState } from "react";
import api from "./api";
import "./App.css";

/* ===========================
   Liquid glass / glassmorphism
   Single-file UI change — no libs
   =========================== */

const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const statusTone = (s) =>
  ({
    CREATED: "#6b7280",
    INV_RESERVED: "#60a5fa",
    INV_FAILED: "#ef4444",
    PAY_AUTH: "#34d399",
    PAY_FAILED: "#f59e0b",
    SHIPPED: "#22c55e",
    DLQ: "#ef4444",
  }[s] || "#6b7280");

const Badge = ({ children, color = "#60a5fa" }) => (
  <span style={{ display: "inline-block", padding: "6px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, color, background: `${color}20`, border: `1px solid ${color}33` }}>
    {children}
  </span>
);

const Button = ({ children, variant = "solid", color = "#60a5fa", ...props }) => {
  const base = { cursor: "pointer", borderRadius: 12, padding: "10px 14px", fontWeight: 800, border: "1px solid transparent", transition: "all .16s ease", fontSize: 14 };
  const styles = variant === "solid" ? { ...base, background: color, color: "white", boxShadow: "0 8px 24px rgba(15,23,42,.12)" } : { ...base, background: "transparent", color: "#e6eef8", border: `1px solid ${color}55` };
  return <button {...props} style={{ ...styles, opacity: props.disabled ? 0.6 : 1 }}>{children}</button>;
};

const Field = ({ label, children }) => (
  <label style={{ display: "grid", gap: 6, marginBottom: 12 }}>
    <span style={{ fontSize: 13, color: "rgba(255,255,255,0.85)", fontWeight: 700 }}>{label}</span>
    {children}
  </label>
);

const GlassCard = ({ title, right, children, style }) => (
  <div className="glass-card" style={{ padding: 18, borderRadius: 14, position: "relative", overflow: "hidden", ...style }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
      <h3 style={{ margin: 0, fontSize: 18, color: "white", textShadow: "0 1px 0 rgba(0,0,0,.35)" }}>{title}</h3>
      {right}
    </div>
    {children}
  </div>
);

/* simple sparkline + bars */
function LineChart({ points, stroke = "#7dd3fc", height = 72 }) {
  const w = 320;
  const h = height;
  if (!points || points.length === 0) return <div style={{ height: h }} />;
  const xs = points.map((p, i) => (i / Math.max(points.length - 1, 1)) * (w - 12) + 6);
  const maxY = Math.max(...points.map((p) => p.v), 1);
  const ys = points.map((p) => h - 6 - (p.v / maxY) * (h - 12));
  const d = xs.map((x, i) => `${i === 0 ? "M" : "L"} ${x},${ys[i]}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} style={{ display: "block" }}>
      <defs>
        <linearGradient id="lg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.18" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d} fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d={`${d} L ${w} ${h} L 0 ${h} Z`} fill="url(#lg)" opacity="0.9" />
      {xs.map((x, i) => <circle key={i} cx={x} cy={ys[i]} r="2.6" fill={stroke} />)}
    </svg>
  );
}

function Bars({ data, height = 72 }) {
  const w = 320;
  const h = height;
  const keys = Object.keys(data || {});
  if (keys.length === 0) return <div style={{ height: h }} />;
  const maxV = Math.max(...Object.values(data), 1);
  const bw = (w - 20) / keys.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} style={{ display: "block" }}>
      {keys.map((k, i) => {
        const v = data[k];
        const tone = statusTone(k);
        const bh = ((v / maxV) * (h - 20)) + 1;
        const x = 10 + i * bw;
        const y = h - 10 - bh;
        return (
          <g key={k}>
            <rect x={x} y={y} width={bw - 8} height={bh} rx="6" fill={`${tone}99`} />
            <text x={x + (bw - 8) / 2} y={h - 2} fill="#cbd5e1" fontSize="10" textAnchor="middle">{k.replace("PAY_AUTH","PAY").replace("INV_RESERVED","INV")}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* KPI box */
const KPI = ({ label, value }) => (
  <div style={{ padding: 12, borderRadius: 10, background: "linear-gradient(180deg, rgba(255,255,255,0.04), rgba(255,255,255,0.02))", border: "1px solid rgba(255,255,255,0.06)" }}>
    <div style={{ fontSize: 12, color: "rgba(255,255,255,0.75)", marginBottom: 6 }}>{label}</div>
    <div style={{ fontSize: 20, fontWeight: 800, color: "white" }}>{value}</div>
  </div>
);

/* ===========================
   App logic (unchanged APIs)
   =========================== */

export default function App() {
  // create
  const [userName, setUserName] = useState("");
  const [itemName, setItemName] = useState("");
  const [amount, setAmount] = useState("");
  const [creating, setCreating] = useState(false);

  // order
  const [orderId, setOrderId] = useState("");
  const [timeline, setTimeline] = useState([]);
  const sseRef = useRef(null);

  // data
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [selectedUser, setSelectedUser] = useState("");
  const [userDetails, setUserDetails] = useState(null);

  const apiBase = import.meta.env.VITE_API || "http://localhost:4000/api";
  const formValid = userName.trim() && itemName.trim() && Number(amount) > 0;

  async function createOrder(e) {
    e?.preventDefault?.();
    if (!formValid) return;
    setCreating(true);
    try {
      const amt = Number(amount);
      const { data } = await api.post("/orders", { userName, itemName, amount: amt });
      setOrderId(data.orderId);
      setTimeline([{ type: "OrderCreated", at: new Date().toISOString() }]);
      connectSSE(data.orderId);
      await Promise.all([loadUsers(), loadOrders()]);
      setItemName(""); setAmount("");
    } finally { setCreating(false); }
  }

  async function loadOrder() { if (!orderId) return; const { data } = await api.get(`/orders/${orderId}`); setTimeline(data?.timeline || []); }
  function connectSSE(id = orderId) {
    if (!id) return;
    sseRef.current?.close();
    const es = new EventSource(`${apiBase}/orders/${id}/stream`);
    es.onmessage = (msg) => {
      const evt = JSON.parse(msg.data);
      setTimeline((t) => [...t, { type: evt.type, at: new Date().toISOString() }]);
      loadOrders(); loadUsers();
    };
    sseRef.current = es;
  }
  async function retry() { if (!orderId) return; await api.post(`/orders/${orderId}/retry`); }
  async function releaseInventory() { if (!orderId) return; await api.post(`/orders/${orderId}/compensate/inventory`); }

  async function loadUsers() { const { data } = await api.get("/users"); setUsers(data); }
  async function loadOrders() { const { data } = await api.get("/orders"); setOrders(data || []); }
  async function openUser(name) { setSelectedUser(name); const { data } = await api.get(`/users/${name}`); setUserDetails(data); }
  async function setUserFeature(name, features) {
    const { data } = await api.post(`/users/${name}/features`, features);
    setUserDetails((u) => (u ? { ...u, features: data.features } : u));
    await Promise.all([loadUsers(), openUser(name), loadOrders()]);
  }

  useEffect(() => { loadUsers(); loadOrders(); return () => sseRef.current?.close(); }, []);

  const metrics = useMemo(() => {
    const totalUsers = users.length;
    const totalOrders = orders.length;
    const gmv = orders.reduce((s, o) => s + (o.amount || 0), 0);
    const shipped = orders.filter((o) => o.status === "SHIPPED").length;
    const failed = orders.filter((o) => ["INV_FAILED", "PAY_FAILED", "DLQ"].includes(o.status)).length;
    const successRate = totalOrders ? Math.round((shipped / totalOrders) * 100) : 0;
    const statusCounts = orders.reduce((m, o) => ((m[o.status] = (m[o.status] || 0) + 1), m), {});
    const byMinute = {};
    orders.forEach((o) => {
      const t = new Date(o.createdAt || o.updatedAt || Date.now());
      const key = `${t.getHours().toString().padStart(2, "0")}:${t.getMinutes().toString().padStart(2, "0")}`;
      byMinute[key] = (byMinute[key] || 0) + 1;
    });
    const trend = Object.entries(byMinute).slice(-12).map(([k, v]) => ({ k, v }));
    const recent = [...orders].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 10);
    return { totalUsers, totalOrders, gmv, shipped, failed, successRate, statusCounts, trend, recent };
  }, [users, orders]);

  return (
    <div style={{ minHeight: "100vh", padding: 28, fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial", background: "linear-gradient(180deg,#0f1724,#071021)", color: "white", position: "relative", overflow: "hidden" }}>
      {/* animated blobs (liquid glass feel) */}
      <div className="blob blob-a" />
      <div className="blob blob-b" />
      <div className="blob blob-c" />

      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 20 }}>
        {/* LEFT: Dashboard panels */}
        <div style={{ display: "grid", gap: 18 }}>
          <GlassCard title="Overview" right={<Button variant="outline" color="#ffffff" onClick={() => { loadUsers(); loadOrders(); }}>Refresh</Button>}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
              <KPI label="Users" value={metrics.totalUsers} />
              <KPI label="Orders" value={metrics.totalOrders} />
              <KPI label="GMV" value={fmt.format(metrics.gmv)} />
              <KPI label="Success" value={`${metrics.successRate}%`} />
            </div>
          </GlassCard>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 18 }}>
            <GlassCard title="Orders Trend">
              <LineChart points={metrics.trend} stroke="#7dd3fc" />
              <div style={{ marginTop: 8, color: "rgba(255,255,255,0.7)", fontSize: 12 }}>{metrics.trend.map(p => `${p.k}:${p.v}`).join(" • ")}</div>
            </GlassCard>

            <GlassCard title="Status Breakdown">
              <Bars data={metrics.statusCounts} />
              <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {Object.entries(metrics.statusCounts).length === 0 && <div style={{ color: "rgba(255,255,255,0.6)" }}>No data</div>}
                {Object.entries(metrics.statusCounts).map(([k, v]) => <Badge key={k} color={statusTone(k)}>{k}: {v}</Badge>)}
              </div>
            </GlassCard>
          </div>

          <GlassCard title="Recent Activity">
            <div style={{ overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "rgba(255,255,255,0.75)", fontSize: 13 }}>
                    <th style={thStyle}>Order</th>
                    <th style={thStyle}>User</th>
                    <th style={thStyle}>Item</th>
                    <th style={{ ...thStyle, textAlign: "right" }}>Amount</th>
                    <th style={thStyle}>Status</th>
                    <th style={thStyle}></th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.recent.length === 0 && <tr><td colSpan="6" style={{ padding: 18, color: "rgba(255,255,255,0.6)", textAlign: "center" }}>No orders yet.</td></tr>}
                  {metrics.recent.map((o, i) => (
                    <tr key={o.orderId} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", background: i % 2 ? "rgba(255,255,255,0.02)" : "transparent" }}>
                      <td style={{ padding: 8 }}><code style={{ color: "white" }}>{o.orderId}</code></td>
                      <td style={{ padding: 8 }}>{o.userName}</td>
                      <td style={{ padding: 8 }}>{o.itemName}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>{fmt.format(o.amount || 0)}</td>
                      <td style={{ padding: 8 }}><Badge color={statusTone(o.status)}>{o.status}</Badge></td>
                      <td style={{ padding: 8, textAlign: "right" }}><Button variant="outline" color="#ffffff" onClick={() => { setOrderId(o.orderId); setTimeline(o.timeline || []); connectSSE(o.orderId); }}>Live</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>

        {/* RIGHT: Create + Users + Details */}
        <div style={{ display: "grid", gap: 18 }}>
          <GlassCard title="Create Order" right={<Badge color="#ffffff">{orderId ? "Active" : "Ready"}</Badge>}>
            <form onSubmit={createOrder} style={{ display: "grid", gap: 10 }}>
              <Field label="User name">
                <input value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="e.g. Vishal" style={inputStyleGlass} />
              </Field>
              <Field label="Item">
                <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="e.g. Velvet Lipstick" style={inputStyleGlass} />
              </Field>
              <Field label="Amount">
                <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 1299" style={inputStyleGlass} min={1} />
              </Field>

              <div style={{ display: "flex", gap: 8 }}>
                <Button type="submit" color="#60a5fa" disabled={!formValid || creating}>{creating ? "Creating..." : "Create"}</Button>
                <Button variant="outline" color="#cbd5e1" type="button" onClick={() => { setItemName(""); setAmount(""); }}>Clear</Button>
              </div>
            </form>

            <hr style={{ border: 0, height: 1, background: "rgba(255,255,255,0.04)", margin: "12px 0" }} />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="paste an orderId" style={{ ...inputStyleGlass, gridColumn: "span 2" }} />
              <Button variant="outline" color="#cbd5e1" onClick={loadOrder}>Load</Button>
              <Button variant="outline" color="#34d399" onClick={() => connectSSE()}>Live</Button>
              <Button variant="outline" color="#f59e0b" onClick={retry}>Retry</Button>
              <Button variant="outline" color="#ef4444" onClick={releaseInventory}>Release</Button>
            </div>

            <h4 style={{ marginTop: 12, marginBottom: 8, color: "rgba(255,255,255,0.9)" }}>Timeline</h4>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 160, overflow: "auto" }}>
              {timeline.length === 0 && <li style={{ color: "rgba(255,255,255,0.6)" }}>No events yet.</li>}
              {timeline.map((e, i) => (
                <li key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", borderRadius: 8, background: "rgba(255,255,255,0.02)", marginBottom: 8, border: "1px solid rgba(255,255,255,0.03)" }}>
                  <div style={{ color: "rgba(255,255,255,0.9)", fontSize: 13 }}>{e.type}</div>
                  <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 12 }}>{e.at.replace("T", " ").slice(0, 19)}</div>
                </li>
              ))}
            </ul>
          </GlassCard>

          <GlassCard title="All Users" right={<Button variant="outline" color="#e6eef8" onClick={() => loadUsers()}>Refresh</Button>}>
            <div style={{ overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ color: "rgba(255,255,255,0.85)", fontSize: 13 }}>
                    <th style={thStyle}>User</th>
                    <th style={thStyle}>Orders</th>
                    <th style={thStyle}>Total</th>
                    <th style={thStyle}>Last</th>
                    <th style={thStyle}></th>
                  </tr>
                </thead>
                <tbody>
                  {users.length === 0 && <tr><td colSpan="5" style={{ padding: 16, color: "rgba(255,255,255,0.7)", textAlign: "center" }}>No users yet.</td></tr>}
                  {users.map((u, idx) => (
                    <tr key={u.userName} style={{ borderBottom: "1px solid rgba(255,255,255,0.03)", background: idx % 2 ? "rgba(255,255,255,0.01)" : "transparent" }}>
                      <td style={{ padding: 8 }}>{u.userName}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>{u.orders}</td>
                      <td style={{ padding: 8, textAlign: "right" }}>{fmt.format(u.totalAmount || 0)}</td>
                      <td style={{ padding: 8 }}><Badge color={statusTone(u.lastStatus)}>{u.lastStatus || "—"}</Badge></td>
                      <td style={{ padding: 8, textAlign: "right" }}><Button variant="outline" color="#e6eef8" onClick={() => openUser(u.userName)}>Open</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          <GlassCard title="User Details">
            {!selectedUser && <div style={{ color: "rgba(255,255,255,0.7)" }}>Select a user to view details.</div>}
            {selectedUser && userDetails && (
              <>
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{userDetails?.userName}</div>
                  {userDetails.features?.vip && <Badge color="#c084fc">VIP</Badge>}
                  {typeof userDetails.features?.discountPct === "number" && userDetails.features.discountPct > 0 && <Badge color="#fb923c">{userDetails.features.discountPct}% OFF</Badge>}
                </div>

                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 13, color: "rgba(255,255,255,0.85)", marginBottom: 6 }}>Exclusive Features</div>
                  <pre style={{ background: "rgba(255,255,255,0.02)", padding: 10, borderRadius: 8, border: "1px solid rgba(255,255,255,0.04)", color: "white", maxHeight: 120, overflow: "auto" }}>
                    {JSON.stringify(userDetails?.features || {}, null, 2)}
                  </pre>
                </div>

                <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                  <Button color="#c084fc" onClick={() => setUserFeature(selectedUser, { vip: true })}>Make VIP</Button>
                  <Button color="#fb923c" onClick={() => setUserFeature(selectedUser, { discountPct: 10 })}>Set 10% Discount</Button>
                  <Button variant="outline" color="#e6eef8" onClick={() => setUserFeature(selectedUser, { discountPct: 0 })}>Remove Discount</Button>
                </div>

                <div>
                  <div style={{ fontSize: 13, color: "rgba(255,255,255,0.85)", marginBottom: 8 }}>Orders</div>
                  <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 200, overflow: "auto" }}>
                    {(userDetails?.orders || []).length === 0 && <li style={{ color: "rgba(255,255,255,0.7)" }}>No orders yet.</li>}
                    {(userDetails?.orders || []).map((o) => (
                      <li key={o.orderId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderRadius: 8, background: "rgba(255,255,255,0.02)", marginBottom: 8, border: "1px solid rgba(255,255,255,0.03)" }}>
                        <div>
                          <div style={{ fontSize: 13 }}><strong>{o.itemName}</strong> <span style={{ color: "rgba(255,255,255,0.9)" }}>• {fmt.format(o.amount || 0)}</span></div>
                          <div style={{ color: "rgba(255,255,255,0.6)", fontSize: 12 }}>{o.orderId}</div>
                        </div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <Badge color={statusTone(o.status)}>{o.status}</Badge>
                          <Button variant="outline" color="#e6eef8" onClick={() => { setOrderId(o.orderId); setTimeline(o.timeline || []); connectSSE(o.orderId); }}>Live</Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </GlassCard>
        </div>
      </div>

      {/* tiny styles injected locally so you don't need to edit App.css */}
      <style>{`
        .glass-card {
          background: linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.03));
          border: 1px solid rgba(255,255,255,0.06);
          backdrop-filter: blur(8px) saturate(120%);
          -webkit-backdrop-filter: blur(8px) saturate(120%);
          box-shadow: 0 8px 40px rgba(1,6,23,0.55);
        }
        .blob {
          position: absolute;
          filter: blur(54px) saturate(150%);
          opacity: 0.36;
          transform: translate3d(0,0,0);
          mix-blend-mode: screen;
          border-radius: 50%;
          animation: float 8s ease-in-out infinite;
        }
        .blob-a { width: 420px; height: 420px; left: -120px; top: -80px; background: linear-gradient(135deg, rgba(96,165,250,0.85), rgba(124,58,237,0.6)); animation-duration: 10s; }
        .blob-b { width: 280px; height: 280px; right: -80px; top: -40px; background: linear-gradient(135deg, rgba(34,211,153,0.85), rgba(6,182,212,0.6)); animation-duration: 12s; animation-delay: 1s; }
        .blob-c { width: 380px; height: 380px; left: 20%; bottom: -140px; background: linear-gradient(135deg, rgba(251,146,60,0.85), rgba(236,72,153,0.5)); animation-duration: 14s; animation-delay: 0.6s; opacity: 0.22; }
        @keyframes float { 0% { transform: translateY(0) scale(1);} 50% { transform: translateY(-18px) scale(1.02);} 100% { transform: translateY(0) scale(1);} }
        input { font-size: 14px; color: white; }
        code { font-size: 12px; color: #dbeafe; }
      `}</style>
    </div>
  );
}

/* small local styles used by the file */
const inputStyleGlass = {
  borderRadius: 10,
  border: "1px solid rgba(255,255,255,0.06)",
  padding: "10px 12px",
  outline: "none",
  background: "linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01))",
  color: "white",
};
const thStyle = { fontSize: 13, color: "rgba(255,255,255,0.85)", fontWeight: 700, paddingBottom: 6 };
