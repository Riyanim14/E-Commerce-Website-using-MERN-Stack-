import { useEffect, useRef, useState } from "react";
import api from "./api";
import "./App.css";

/** ---------- tiny UI helpers (no extra files) ---------- */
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
    }}
  >
    {children}
  </span>
);

const Button = ({ children, variant = "solid", tone = "#2563eb", ...props }) => {
  const base = {
    cursor: "pointer",
    borderRadius: 10,
    padding: "10px 14px",
    fontWeight: 700,
    border: "1px solid transparent",
    transition: "all .15s ease",
  };
  const styles =
    variant === "solid"
      ? { ...base, background: tone, color: "white" }
      : { ...base, background: "transparent", color: tone, border: `1px solid ${tone}66` };
  return (
    <button
      {...props}
      style={{
        ...styles,
        opacity: props.disabled ? 0.6 : 1,
        boxShadow: variant === "solid" ? "0 8px 18px rgba(0,0,0,.15)" : "none",
      }}
    >
      {children}
    </button>
  );
};

const Field = ({ label, children }) => (
  <label style={{ display: "grid", gap: 6, marginBottom: 12 }}>
    <span style={{ fontSize: 13, color: "#9ca3af", fontWeight: 600 }}>{label}</span>
    {children}
  </label>
);

const Card = ({ title, children, right }) => (
  <section
    style={{
      border: "1px solid #3f3f46",
      background: "linear-gradient(180deg,#18181b,#0b0b0c)",
      borderRadius: 14,
      padding: 18,
      boxShadow: "0 10px 30px rgba(0,0,0,.25)",
      minHeight: 220,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
      <h2 style={{ margin: 0, fontSize: 22 }}> {title} </h2>
      {right}
    </div>
    {children}
  </section>
);

export default function App() {
  // form fields
  const [userName, setUserName] = useState("");
  const [itemName, setItemName] = useState("");
  const [amount, setAmount] = useState("");

  // created order
  const [orderId, setOrderId] = useState("");
  const [timeline, setTimeline] = useState([]);
  const sseRef = useRef(null);

  // users list + selected user details
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState("");
  const [userDetails, setUserDetails] = useState(null);

  // local UI state
  const [creating, setCreating] = useState(false);

  // ---- helpers ----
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
      loadUsers();
      // clear inputs for a fresh feel
      setItemName("");
      setAmount("");
    } finally {
      setCreating(false);
    }
  }

  async function loadOrder() {
    if (!orderId) return;
    const { data } = await api.get(`/orders/${orderId}`);
    setTimeline(data?.timeline || []);
  }

  function connectSSE(id = orderId) {
    if (!id) return;
    sseRef.current?.close();
    const es = new EventSource(`${apiBase}/orders/${id}/stream`);
    es.onmessage = (msg) => {
      const evt = JSON.parse(msg.data);
      setTimeline((t) => [...t, { type: evt.type, at: new Date().toISOString() }]);
    };
    sseRef.current = es;
  }

  async function retry() {
    if (!orderId) return;
    await api.post(`/orders/${orderId}/retry`);
  }
  async function releaseInventory() {
    if (!orderId) return;
    await api.post(`/orders/${orderId}/compensate/inventory`);
  }

  async function loadUsers() {
    const { data } = await api.get("/users");
    setUsers(data);
  }

  async function openUser(name) {
    setSelectedUser(name);
    const { data } = await api.get(`/users/${name}`);
    setUserDetails(data);
  }

  async function setUserFeature(name, features) {
    const { data } = await api.post(`/users/${name}/features`, features);
    setUserDetails((u) => (u ? { ...u, features: data.features } : u));
    loadUsers();
    openUser(name);
  }

  useEffect(() => {
    loadUsers();
    return () => sseRef.current?.close();
  }, []);

  return (
    <div
      className="app"
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1.15fr 1fr",
        gap: 18,
        padding: 22,
        color: "white",
        fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial",
      }}
    >
      {/* LEFT: Create Order */}
      <Card
        title="Create Order"
        right={
          <Badge tone="#71717a">
            {orderId ? "Active Order" : "Ready"}
          </Badge>
        }
      >
        <form onSubmit={createOrder} style={{ display: "grid", gap: 10 }}>
          <Field label="User name">
            <input
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder="e.g. Vishal"
              style={inputStyle}
            />
          </Field>

          <Field label="Item">
            <input
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="e.g. Velvet Lipstick"
              style={inputStyle}
            />
          </Field>

          <Field label="Amount">
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 1299"
              style={inputStyle}
              min={1}
            />
          </Field>

          <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
            <Button type="submit" disabled={!formValid || creating}>
              {creating ? "Creating..." : "Create"}
            </Button>
            <Button variant="outline" tone="#9ca3af" type="button" onClick={() => { setItemName(""); setAmount(""); }}>
              Clear
            </Button>
          </div>
        </form>

        <hr style={hrStyle} />

        <h3 style={{ margin: "6px 0 8px" }}>Order Controls</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <input
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="paste an orderId"
            style={{ ...inputStyle, gridColumn: "span 2" }}
          />
          <Button onClick={loadOrder} variant="outline">Load</Button>
          <Button onClick={() => connectSSE()} variant="outline" tone="#10b981">Live</Button>
          <Button onClick={retry} variant="outline" tone="#f59e0b">Retry</Button>
          <Button onClick={releaseInventory} variant="outline" tone="#ef4444">Release Inventory</Button>
        </div>

        <h3 style={{ margin: "14px 0 8px" }}>Timeline</h3>
        <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 240, overflow: "auto" }}>
          {timeline.length === 0 && (
            <li style={{ color: "#9ca3af" }}>No events yet.</li>
          )}
          {timeline.map((e, i) => (
            <li
              key={i}
              style={{
                display: "grid",
                gridTemplateColumns: "140px 1fr",
                gap: 10,
                alignItems: "center",
                padding: "6px 8px",
                borderRadius: 8,
                background: "#ffffff08",
                marginBottom: 6,
                border: "1px solid #ffffff14",
              }}
            >
              <span style={{ color: "#a1a1aa", fontSize: 12 }}>{e.at.replace("T", " ").slice(0, 19)}</span>
              <span style={{ fontWeight: 700 }}>{e.type}</span>
            </li>
          ))}
        </ul>
      </Card>

      {/* MIDDLE: Users */}
      <Card
        title="All Users"
        right={<Button variant="outline" onClick={loadUsers}>Refresh</Button>}
      >
        <div style={{ overflow: "auto" }}>
          <table width="100%" cellPadding="8" style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr style={{ background: "#ffffff0a" }}>
                <th align="left" style={thStyle}>User</th>
                <th align="right" style={thStyle}>Orders</th>
                <th align="right" style={thStyle}>Total Amount</th>
                <th align="left" style={thStyle}>Last Status</th>
                <th style={thStyle}></th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 && (
                <tr>
                  <td colSpan="5" style={{ padding: 18, color: "#9ca3af", textAlign: "center" }}>
                    No users yet. Create an order to see data here.
                  </td>
                </tr>
              )}
              {users.map((u, idx) => (
                <tr
                  key={u.userName}
                  style={{
                    borderBottom: "1px solid #ffffff12",
                    background: idx % 2 ? "#ffffff04" : "transparent",
                  }}
                >
                  <td>{u.userName}</td>
                  <td align="right">{u.orders}</td>
                  <td align="right">{fmt.format(u.totalAmount || 0)}</td>
                  <td>
                    <Badge tone={statusTone(u.lastStatus)}>{u.lastStatus || "—"}</Badge>
                  </td>
                  <td align="right">
                    <Button variant="outline" onClick={() => openUser(u.userName)}>Open</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* RIGHT: User Details */}
      <Card title="User Details">
        {!selectedUser && (
          <p style={{ color: "#9ca3af", margin: 0 }}>Select a user from the middle table.</p>
        )}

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
            <pre
              style={{
                background: "#111827",
                color: "#e5e7eb",
                padding: 10,
                borderRadius: 10,
                border: "1px solid #ffffff14",
                maxHeight: 140,
                overflow: "auto",
              }}
            >
{JSON.stringify(userDetails?.features || {}, null, 2)}
            </pre>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <Button onClick={() => setUserFeature(selectedUser, { vip: true })} tone="#a855f7">Make VIP</Button>
              <Button onClick={() => setUserFeature(selectedUser, { discountPct: 10 })} tone="#f97316">Set 10% Discount</Button>
              <Button onClick={() => setUserFeature(selectedUser, { discountPct: 0 })} variant="outline" tone="#9ca3af">Remove Discount</Button>
            </div>

            <h4 style={{ margin: "8px 0" }}>Orders</h4>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 240, overflow: "auto" }}>
              {(userDetails?.orders || []).length === 0 && (
                <li style={{ color: "#9ca3af" }}>No orders yet for this user.</li>
              )}
              {(userDetails?.orders || []).map((o) => (
                <li
                  key={o.orderId}
                  style={{
                    padding: "10px 12px",
                    border: "1px solid #ffffff14",
                    borderRadius: 10,
                    display: "grid",
                    gridTemplateColumns: "1fr auto",
                    alignItems: "center",
                    marginBottom: 8,
                    background: "#ffffff08",
                  }}
                >
                  <div style={{ display: "grid", gap: 4 }}>
                    <span style={{ fontSize: 12, color: "#9ca3af" }}>
                      <code>{o.orderId}</code>
                    </span>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong>{o.itemName}</strong>
                      <span style={{ color: "#e5e7eb" }}>{fmt.format(o.amount || 0)}</span>
                      <Badge tone={statusTone(o.status)}>{o.status}</Badge>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setOrderId(o.orderId);
                      setTimeline(o.timeline || []);
                      connectSSE(o.orderId);
                    }}
                  >
                    Live
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

/** ---------- styling bits ---------- */
const inputStyle = {
  background: "#09090b",
  color: "white",
  border: "1px solid #3f3f46",
  borderRadius: 10,
  padding: "10px 12px",
  outline: "none",
  transition: "border .15s ease, box-shadow .15s ease",
};
const hrStyle = { border: 0, height: 1, background: "#ffffff1a", margin: "14px 0" };

const thStyle = {
  fontSize: "13px",
  fontWeight: 600,
  color: "#a1a1aa",
  textTransform: "uppercase",
  paddingBottom: "6px",
};
