import React, { useState, useEffect } from "react";
import { api } from "../api";
import "./OrderDashboard.css";

export default function OrderDashboard() {
  const [orders, setOrders] = useState([]);
  const [newOrder, setNewOrder] = useState({ user: "", items: "", total: "" });

  // Fetch all orders
  const fetchOrders = async () => {
    try {
      const res = await api.get("/orders");
      setOrders(res.data);
    } catch (err) {
      console.error("Error fetching orders:", err);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  // Handle submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.post("/orders", newOrder);
      setNewOrder({ user: "", items: "", total: "" });
      fetchOrders();
    } catch (err) {
      console.error("Error submitting order:", err);
    }
  };

  return (
    <div className="dashboard-container">
      <h1 className="title">💄 Makeup Order Dashboard</h1>

      <form onSubmit={handleSubmit} className="order-form">
        <input
          type="text"
          placeholder="User Name"
          value={newOrder.user}
          onChange={(e) => setNewOrder({ ...newOrder, user: e.target.value })}
          required
        />
        <input
          type="text"
          placeholder="Items"
          value={newOrder.items}
          onChange={(e) => setNewOrder({ ...newOrder, items: e.target.value })}
          required
        />
        <input
          type="number"
          placeholder="Total (₹)"
          value={newOrder.total}
          onChange={(e) => setNewOrder({ ...newOrder, total: e.target.value })}
          required
        />
        <button type="submit">Submit Order</button>
      </form>

      <h2>📋 Existing Orders</h2>
      <ul className="order-list">
        {orders.map((order, index) => (
          <li key={index}>
            <span className="username">{order.user}</span> –{" "}
            <span className="items">{order.items}</span> – ₹
            <span className="total">{order.total}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
