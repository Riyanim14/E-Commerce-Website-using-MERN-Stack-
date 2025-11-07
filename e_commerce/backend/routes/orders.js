import { Router } from "express";
import crypto from "crypto";
import { OrderAgg, EventLog } from "../models/Order.js";

const r = Router();

// --- SSE per order (unchanged) ---
r.get("/:id/stream", (req, res) => {
  const id = req.params.id;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();
  req.app.locals.sseClients.set(id, res);
  req.on("close", () => req.app.locals.sseClients.delete(id));
});

// --- Create order (FIRST PAGE FORM) ---
// expects: { userName, itemName, amount }
r.post("/", async (req, res) => {
  const { userName = "", itemName = "", amount = 0 } = req.body || {};
  if (!userName || !itemName || amount <= 0) {
    return res.status(400).json({ error: "userName, itemName, amount are required" });
  }

  // get latest features for this user (if any)
  const latest = await OrderAgg.findOne({ userName }).sort({ createdAt: -1 }).lean();
  const features = latest?.userFeatures || {};
  const pct = Number(features.discountPct || 0);
  const finalAmount = Math.round(amount * (1 - pct / 100));

  const orderId = crypto.randomUUID();
  const now = new Date().toISOString();

  const evt = {
    meta: { eventId: crypto.randomUUID(), correlationId: orderId, timestamp: now, version: "v1" },
    type: "OrderCreated",
    key: orderId,
    data: { orderId, userName, itemName, amount: finalAmount }
  };

  await OrderAgg.create({
    orderId,
    userName,
    itemName,
    amountOriginal: amount,
    amount: finalAmount,
    status: "CREATED",
    timeline: [{ type: evt.type, at: now }],
    lastInput: { userName, itemName, amount },
    userFeatures: features
  });

  await EventLog.create(evt);

  // kick off async pipeline
  req.app.locals.startWorkflow(orderId);
  res.json({ orderId });
});


// --- Read order snapshot ---
r.get("/:id", async (req, res) => {
  const doc = await OrderAgg.findOne({ orderId: req.params.id });
  if (!doc) return res.status(404).json({ error: "not found" });
  res.json(doc);
});

// --- List recent orders (optional) ---
r.get("/", async (_req, res) => {
  const rows = await OrderAgg.find().sort({ createdAt: -1 }).limit(100);
  res.json(rows);
});

// --- Manual retry ---
r.post("/:id/retry", async (req, res) => {
  const id = req.params.id;
  const agg = await OrderAgg.findOne({ orderId: id });
  if (!agg) return res.status(404).json({ error: "not found" });

  const now = new Date().toISOString();
  const evt = {
    meta: { eventId: crypto.randomUUID(), correlationId: id, timestamp: now, version: "v1" },
    type: "OrderCreated",
    key: id,
    data: { orderId: id, ...agg.lastInput }
  };
  await EventLog.create(evt);

  await OrderAgg.updateOne(
    { orderId: id },
    { $set: { status: "CREATED", attempts: {} }, $push: { timeline: { type: "RetryRequested", at: now } } }
  );

  req.app.locals.startWorkflow(id);
  res.json({ ok: true });
});

// --- Compensation example ---
r.post("/:id/compensate/inventory", async (req, res) => {
  const id = req.params.id;
  const now = new Date().toISOString();
  const evt = {
    meta: { eventId: crypto.randomUUID(), correlationId: id, timestamp: now, version: "v1" },
    type: "ReleaseInventory",
    key: id,
    data: { orderId: id }
  };
  await EventLog.create(evt);
  await OrderAgg.updateOne({ orderId: id }, { $push: { timeline: { type: "ReleaseInventory", at: now } } });
  res.json({ ok: true });
});

/* ---------------------------
   USERS ENDPOINTS
   - GET /api/users           -> list users + totals + latest status
   - GET /api/users/:name     -> all orders for that user + features
   - POST /api/users/:name/features -> set per-user features (exclusive)
--------------------------- */

// // list all users with aggregate info
// r.get("/..users", async (_req, res) => {
//   // NOTE: path is "/api/orders/..users" so it doesn't conflict with :id routes
//   const agg = await OrderAgg.aggregate([
//     {
//       $group: {
//         _id: "$userName",
//         orders: { $sum: 1 },
//         totalAmount: { $sum: "$amount" },
//         lastStatus: { $last: "$status" }
//       }
//     },
//     { $sort: { _id: 1 } }
//   ]);
//   res.json(agg.map(x => ({ userName: x._id, orders: x.orders, totalAmount: x.totalAmount, lastStatus: x.lastStatus })));
// });

// // details for a single user
// r.get("/..users/:name", async (req, res) => {
//   const name = req.params.name;
//   const orders = await OrderAgg.find({ userName: name }).sort({ createdAt: -1 }).lean();

//   // derive combined features: last non-empty features among orders
//   const combinedFeatures = {};
//   for (const o of orders) Object.assign(combinedFeatures, o.userFeatures || {});

//   res.json({ userName: name, features: combinedFeatures, orders });
// });

// // set per-user features (applies to all their orders from now on by denormalizing into newest order)
// r.post("/..users/:name/features", async (req, res) => {
//   const name = req.params.name;
//   const features = req.body || {}; // e.g. { vip: true, discountPct: 10 }

//   // update most recent order doc for this user (simple denormalization)
//   const latest = await OrderAgg.findOne({ userName: name }).sort({ createdAt: -1 });
//   if (!latest) return res.status(404).json({ error: "user not found" });

//   latest.userFeatures = { ...(latest.userFeatures || {}), ...features };
//   await latest.save();

//   res.json({ ok: true, features: latest.userFeatures });
// });

export default r;
