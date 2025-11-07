import { useEffect, useMemo, useRef, useState } from "react";
import api from "./api";
import "./App.css";

/** -------------------- tiny UI helpers -------------------- */
const fmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const statusTone = (s) =>
  ({
    CREATED: "#6b7280",
    INV_RESERVED: "#2563eb",
    INV_FAILED: "#ef4444",
    PAY_AUTH: "#10b981",
    PAY_FAILED: "#f59e0b",
    SHIPPED: "#22c55e",
    DLQ: "#ef4444",
  }[s] || "#6b7280");

const Badge = ({ children, tone = "#374151" }) => (
  <span
    style={{
      display: "inline-block",
      padding: "2px 8px",
      borderRadius: 999,
      background: `${tone}22`,
      color: tone,
      fontSize: 12,
      fontWeight: 600,
      border: `1px solid ${tone}55`,
      whiteSpace: "nowrap",
    }}
  >
    {children}
  </span>
);
const Button = ({ children, variant = "solid", tone = "#2563eb", ...props }) => {
  const base = { cursor: "pointer", borderRadius: 10, padding: "10px 14px", fontWeight: 700, border: "1px solid transparent", transition: "all .15s ease" };
  const styles = variant === "solid" ? { ...base, background: tone, color: "white" } : { ...base, background: "transparent", color: tone, border: `1px solid ${tone}66` };
  return <button {...props} style={{ ...styles, opacity: props.disabled ? 0.6 : 1 }}>{children}</button>;
};
const Field = ({ label, children }) => (<label style={{ display: "grid", gap: 6, marginBottom: 12 }}><span style={{ fontSize: 13, color: "#9ca3af", fontWeight: 600 }}>{label}</span>{children}</label>);
const Card = ({ title, right, children }) => (
  <section style={{ border: "1px solid #3f3f46", background: "linear-gradient(180deg,#18181b,#0b0b0c)", borderRadius: 14, padding: 18, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

/** simple inline SVG charts (no libs) */
function LineChart({ points, stroke = "#22c55e", height = 80 }) {
  const w = 320;
  const h = height;
  if (!points || points.length === 0) return <div style={{ height: h }} />;
  const xs = points.map((p, i) => (i / Math.max(points.length - 1, 1)) * (w - 10) + 5);
  const maxY = Math.max(...points.map((p) => p.v), 1);
  const ys = points.map((p) => h - 6 - (p.v / maxY) * (h - 12));
  const d = xs.map((x, i) => `${i === 0 ? "M" : "L"} ${x},${ys[i]}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} style={{ display: "block" }}>
      <path d={d} fill="none" stroke={stroke} strokeWidth="2.5" />
      {xs.map((x, i) => <circle key={i} cx={x} cy={ys[i]} r="2.5" fill={stroke} />)}
    </svg>
  );
}
function Bars({ data, height = 80 }) {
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
            <rect x={x} y={y} width={bw - 8} height={bh} fill={`${tone}99`} />
            <text x={x + (bw - 8) / 2} y={h - 2} fill="#a1a1aa" fontSize="10" textAnchor="middle">{k.replace("PAY_AUTH","PAY").replace("INV_RESERVED","INV")}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** -------------------- App -------------------- */
export default function App() {
  // form
  const [userName, setUserName] = useState("");
  const [itemName, setItemName] = useState("");
  const [amount, setAmount] = useState("");
  const [creating, setCreating] = useState(false);

  // order/timeline
  const [orderId, setOrderId] = useState("");
  const [timeline, setTimeline] = useState([]);
  const sseRef = useRef(null);

  // data
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]); // for dashboard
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
    es.onmessage = (msg) => { const evt = JSON.parse(msg.data); setTimeline((t) => [...t, { type: evt.type, at: new Date().toISOString() }]); loadOrders(); loadUsers(); };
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

  /** -------- dashboard metrics (derived) -------- */
  const metrics = useMemo(() => {
    const totalUsers = users.length;
    const totalOrders = orders.length;
    const gmv = orders.reduce((s, o) => s + (o.amount || 0), 0);
    const shipped = orders.filter((o) => o.status === "SHIPPED").length;
    const failed = orders.filter((o) => ["INV_FAILED", "PAY_FAILED", "DLQ"].includes(o.status)).length;
    const successRate = totalOrders ? Math.round((shipped / totalOrders) * 100) : 0;

    // status counts
    const statusCounts = orders.reduce((m, o) => ((m[o.status] = (m[o.status] || 0) + 1), m), {});
    // trend: last 12 points by createdAt minute bucket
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
    <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 18, padding: 22, color: "white", fontFamily: "Inter, system-ui, Segoe UI, Roboto" }}>
      {/* LEFT: Dashboard */}
      <div style={{ display: "grid", gap: 18 }}>
        <Card title="Overview" right={<Button variant="outline" onClick={() => { loadUsers(); loadOrders(); }}>Refresh</Button>}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
            <KPI label="Users" value={metrics.totalUsers} />
            <KPI label="Orders" value={metrics.totalOrders} />
            <KPI label="GMV" value={fmt.format(metrics.gmv)} />
            <KPI label="Success" value={`${metrics.successRate}%`} tone="#22c55e" />
          </div>
        </Card>

        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 18 }}>
          <Card title="Orders Trend (last ~12 buckets)">
            <LineChart points={metrics.trend} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6, color: "#9ca3af", fontSize: 12 }}>
              {metrics.trend.map((p, i) => <span key={i}>{p.k}:{p.v}</span>)}
            </div>
          </Card>

          <Card title="Status Breakdown">
            <Bars data={metrics.statusCounts} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
              {Object.keys(metrics.statusCounts).length === 0 && <span style={{ color: "#9ca3af" }}>No data</span>}
              {Object.entries(metrics.statusCounts).map(([k, v]) => <Badge key={k} tone={statusTone(k)}>{k}: {v}</Badge>)}
            </div>
          </Card>
        </div>

        <Card title="Recent Activity">
          <div style={{ overflow: "auto" }}>
            <table width="100%" cellPadding="8" style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr style={{ background: "#ffffff0a" }}>
                  <th align="left" style={thStyle}>Order</th>
                  <th align="left" style={thStyle}>User</th>
                  <th align="left" style={thStyle}>Item</th>
                  <th align="right" style={thStyle}>Amount</th>
                  <th align="left" style={thStyle}>Status</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {metrics.recent.length === 0 && (
                  <tr><td colSpan="6" style={{ padding: 18, color: "#9ca3af", textAlign: "center" }}>No orders yet.</td></tr>
                )}
                {metrics.recent.map((o, i) => (
                  <tr key={o.orderId} style={{ borderBottom: "1px solid #ffffff12", background: i % 2 ? "#ffffff04" : "transparent" }}>
                    <td><code>{o.orderId}</code></td>
                    <td>{o.userName}</td>
                    <td>{o.itemName}</td>
                    <td align="right">{fmt.format(o.amount || 0)}</td>
                    <td><Badge tone={statusTone(o.status)}>{o.status}</Badge></td>
                    <td align="right">
                      <Button variant="outline" onClick={() => { setOrderId(o.orderId); setTimeline(o.timeline || []); connectSSE(o.orderId); }}>Live</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* RIGHT: Create + Users + User details */}
      <div style={{ display: "grid", gap: 18 }}>
        {/* Create */}
        <Card title="Create Order" right={<Badge tone="#71717a">{orderId ? "Active Order" : "Ready"}</Badge>}>
          <form onSubmit={createOrder} style={{ display: "grid", gap: 10 }}>
            <Field label="User name"><input value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="e.g. Vishal" style={inputStyle} /></Field>
            <Field label="Item"><input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="e.g. Velvet Lipstick" style={inputStyle} /></Field>
            <Field label="Amount"><input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 1299" style={inputStyle} min={1} /></Field>
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <Button type="submit" disabled={!formValid || creating}>{creating ? "Creating..." : "Create"}</Button>
              <Button variant="outline" tone="#9ca3af" type="button" onClick={() => { setItemName(""); setAmount(""); }}>Clear</Button>
            </div>
          </form>

          <hr style={hrStyle} />
          <h3 style={{ margin: "6px 0 8px" }}>Order Controls</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder="paste an orderId" style={{ ...inputStyle, gridColumn: "span 2" }} />
            <Button onClick={loadOrder} variant="outline">Load</Button>
            <Button onClick={() => connectSSE()} variant="outline" tone="#10b981">Live</Button>
            <Button onClick={retry} variant="outline" tone="#f59e0b">Retry</Button>
            <Button onClick={releaseInventory} variant="outline" tone="#ef4444">Release Inventory</Button>
          </div>

          <h3 style={{ margin: "14px 0 8px" }}>Timeline</h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 220, overflow: "auto" }}>
            {timeline.length === 0 && <li style={{ color: "#9ca3af" }}>No events yet.</li>}
            {timeline.map((e, i) => (
              <li key={i} style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10, alignItems: "center", padding: "6px 8px", borderRadius: 8, background: "#ffffff08", marginBottom: 6, border: "1px solid #ffffff14" }}>
                <span style={{ color: "#a1a1aa", fontSize: 12 }}>{e.at.replace("T", " ").slice(0, 19)}</span>
                <span style={{ fontWeight: 700 }}>{e.type}</span>
              </li>
            ))}
          </ul>
        </Card>

        {/* Users list */}
        <Card title="All Users" right={<Button variant="outline" onClick={() => { loadUsers(); }}>Refresh</Button>}>
          <div style={{ overflow: "auto" }}>
            <table width="100%" cellPadding="8" style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr style={{ background: "#ffffff0a" }}>
                  <th align="left" style={thStyle}>User</th>
                  <th align="right" style={thStyle}>Orders</th>
                  <th align="right" style={thStyle}>Total</th>
                  <th align="left" style={thStyle}>Last Status</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 && <tr><td colSpan="5" style={{ padding: 18, color: "#9ca3af", textAlign: "center" }}>No users yet.</td></tr>}
                {users.map((u, idx) => (
                  <tr key={u.userName} style={{ borderBottom: "1px solid #ffffff12", background: idx % 2 ? "#ffffff04" : "transparent" }}>
                    <td>{u.userName}</td>
                    <td align="right">{u.orders}</td>
                    <td align="right">{fmt.format(u.totalAmount || 0)}</td>
                    <td><Badge tone={statusTone(u.lastStatus)}>{u.lastStatus || "—"}</Badge></td>
                    <td align="right"><Button variant="outline" onClick={() => openUser(u.userName)}>Open</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* User details */}
        <Card title="User Details">
          {!selectedUser && <p style={{ color: "#9ca3af", margin: 0 }}>Select a user from the list.</p>}
          {selectedUser && (
            <>
              <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 10 }}>
                <h3 style={{ margin: 0 }}>{userDetails?.userName}</h3>
                {userDetails?.features?.vip && <Badge tone="#a855f7">VIP</Badge>}
                {typeof userDetails?.features?.discountPct === "number" && userDetails.features.discountPct > 0 && (
                  <Badge tone="#f97316">{userDetails.features.discountPct}% OFF</Badge>
                )}
              </div>

              <h4 style={{ margin: "6px 0" }}>Exclusive Features</h4>
              <pre style={{ background: "#111827", color: "#e5e7eb", padding: 10, borderRadius: 10, border: "1px solid #ffffff14", maxHeight: 120, overflow: "auto" }}>
{JSON.stringify(userDetails?.features || {}, null, 2)}
              </pre>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                <Button onClick={() => setUserFeature(selectedUser, { vip: true })} tone="#a855f7">Make VIP</Button>
                <Button onClick={() => setUserFeature(selectedUser, { discountPct: 10 })} tone="#f97316">Set 10% Discount</Button>
                <Button onClick={() => setUserFeature(selectedUser, { discountPct: 0 })} variant="outline" tone="#9ca3af">Remove Discount</Button>
              </div>

              <h4 style={{ margin: "8px 0" }}>Orders</h4>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 200, overflow: "auto" }}>
                {(userDetails?.orders || []).length === 0 && <li style={{ color: "#9ca3af" }}>No orders yet.</li>}
                {(userDetails?.orders || []).map((o) => (
                  <li key={o.orderId} style={{ padding: "10px 12px", border: "1px solid #ffffff14", borderRadius: 10, display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", marginBottom: 8, background: "#ffffff08" }}>
                    <div style={{ display: "grid", gap: 4 }}>
                      <span style={{ fontSize: 12, color: "#9ca3af" }}><code>{o.orderId}</code></span>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong>{o.itemName}</strong>
                        <span style={{ color: "#e5e7eb" }}>{fmt.format(o.amount || 0)}</span>
                        <Badge tone={statusTone(o.status)}>{o.status}</Badge>
                      </div>
                    </div>
                    <Button variant="outline" onClick={() => { setOrderId(o.orderId); setTimeline(o.timeline || []); connectSSE(o.orderId); }}>Live</Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

/** -------------------- styling bits -------------------- */
const inputStyle = {
  background: "#09090b",
  color: "white",
  border: "1px solid #3f3f46",
  borderRadius: 10,
  padding: "10px 12px",
  outline: "none",
};
const hrStyle = { border: 0, height: 1, background: "#ffffff1a", margin: "14px 0" };
const thStyle = { fontSize: "13px", fontWeight: 600, color: "#a1a1aa", textTransform: "uppercase", paddingBottom: "6px" };

const KPI = ({ label, value, tone = "#60a5fa" }) => (
  <div style={{ padding: 12, border: "1px solid #ffffff14", borderRadius: 12, background: "#0b0b0c" }}>
    <div style={{ fontSize: 12, color: "#9ca3af", marginBottom: 6 }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 800, color: "white" }}>{value}</div>
  </div>
);
