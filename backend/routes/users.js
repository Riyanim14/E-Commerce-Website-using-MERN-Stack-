import { Router } from "express";
import { OrderAgg } from "../models/Order.js";

const r = Router();

// GET /api/users → list users + totals
r.get("/", async (_req, res) => {
  const agg = await OrderAgg.aggregate([
    {
      $group: {
        _id: "$userName",
        orders: { $sum: 1 },
        totalAmount: { $sum: "$amount" },
        lastStatus: { $last: "$status" }
      }
    },
    { $sort: { _id: 1 } }
  ]);
  res.json(
    agg.map((x) => ({
      userName: x._id,
      orders: x.orders,
      totalAmount: x.totalAmount,
      lastStatus: x.lastStatus,
    }))
  );
});

// GET /api/users/:name → user details (+ merged features)
r.get("/:name", async (req, res) => {
  const name = req.params.name;
  const orders = await OrderAgg.find({ userName: name }).sort({ createdAt: -1 }).lean();

  // prefer the latest non-empty features object
  let features = {};
  for (const o of orders) {
    if (o.userFeatures && Object.keys(o.userFeatures).length) {
      features = { ...features, ...o.userFeatures };
      break; // latest first because of sort -1
    }
  }

  res.json({ userName: name, features, orders });
});

// POST /api/users/:name/features → set features for ALL orders, and recompute amounts
r.post("/:name/features", async (req, res) => {
  const name = req.params.name;
  const incoming = req.body || {}; // e.g. { vip: true } or { discountPct: 10 }

  const latest = await OrderAgg.findOne({ userName: name }).sort({ createdAt: -1 });
  if (!latest) return res.status(404).json({ error: "User not found" });

  const merged = { ...(latest.userFeatures || {}), ...incoming };

  // write merged features to all user's orders
  await OrderAgg.updateMany({ userName: name }, { $set: { userFeatures: merged } });

  // recompute amounts for all orders (retroactive discount)
  const pct = Number(merged.discountPct || 0);
  const factor = 1 - pct / 100;

  const orders = await OrderAgg.find({ userName: name });
  for (const o of orders) {
    const base = (o.amountOriginal && o.amountOriginal > 0) ? o.amountOriginal : o.amount;
    o.amountOriginal = base;
    o.amount = Math.round(base * factor);
    await o.save();
  }

  res.json({ ok: true, features: merged });
});


export default r;
