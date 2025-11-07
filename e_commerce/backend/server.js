import "dotenv/config";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import mongoose from "mongoose";
import crypto from "crypto";
import ordersRoute from "./routes/orders.js";
import { OrderAgg, EventLog, Dedupe } from "./models/Order.js";
import usersRoute from "./routes/users.js";

const app = express();
app.use(express.json());
app.use(cors({ origin: process.env.CLIENT_ORIGIN, credentials: true }));
app.use(morgan("dev"));

await mongoose.connect(process.env.MONGO_URI);
console.log("✅ MongoDB connected");

app.locals.sseClients = new Map();

async function appendAndBroadcast(evt) {
  try {
    await Dedupe.create({ eventId: evt.meta.eventId, processedAt: new Date() });
  } catch {
    return;
  }
  await EventLog.create(evt);

  const id = evt.data.orderId;
  const timelineEntry = { type: evt.type, at: new Date().toISOString() };

  const set = {};
  if (evt.type === "InventoryReserved") set.status = "INV_RESERVED";
  if (evt.type === "InventoryFailed") set.status = "INV_FAILED";
  if (evt.type === "PaymentAuthorized") set.status = "PAY_AUTH";
  if (evt.type === "PaymentFailed") set.status = "PAY_FAILED";
  if (evt.type === "OrderShipped") set.status = "SHIPPED";
  if (evt.type === "DLQ") set.status = "DLQ";

  await OrderAgg.updateOne(
    { orderId: id },
    { $push: { timeline: timelineEntry }, ...(Object.keys(set).length ? { $set: set } : {}) }
  );

  const client = app.locals.sseClients.get(id);
  if (client) client.write(`data: ${JSON.stringify(evt)}\n\n`);
}

function mkEvt(prevOrId, type, data) {
  const orderId = typeof prevOrId === "string" ? prevOrId : (prevOrId.data?.orderId || prevOrId.orderId);
  const correlationId = typeof prevOrId === "string" ? orderId : (prevOrId.meta?.correlationId || orderId);
  const causationId = typeof prevOrId === "string" ? undefined : prevOrId.meta?.eventId;

  return {
    meta: {
      eventId: crypto.randomUUID(),
      correlationId,
      causationId,
      timestamp: new Date().toISOString(),
      version: "v1"
    },
    type,
    key: orderId,
    data: { orderId, ...(data || {}) }
  };
}

const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 300;
const backoff = (a) => Math.min(4000, BASE_DELAY_MS * Math.pow(2, a - 1)) + Math.floor(Math.random() * 150);

async function processInventory(prev) {
  const orderId = typeof prev === "string" ? prev : prev.data.orderId;
  const agg = await OrderAgg.findOne({ orderId });
  const attempt = (agg?.attempts?.inventory || 0) + 1;

  const ok = Math.random() < 0.9;
  const evt = ok
    ? mkEvt(prev, "InventoryReserved", { reservationId: crypto.randomUUID() })
    : mkEvt(prev, "InventoryFailed", { reason: "Out of stock" });

  await OrderAgg.updateOne({ orderId }, { $set: { "attempts.inventory": attempt } }, { upsert: true });
  await appendAndBroadcast(evt);

  if (ok) setTimeout(() => processPayment(evt).catch(console.error), backoff(1));
  else if (attempt < MAX_ATTEMPTS) setTimeout(() => processInventory(orderId).catch(console.error), backoff(attempt + 1));
  else await appendAndBroadcast(mkEvt(prev, "DLQ", { step: "inventory", reason: "max attempts" }));
}

async function processPayment(prev) {
  const orderId = prev.data.orderId;
  const agg = await OrderAgg.findOne({ orderId });
  const attempt = (agg?.attempts?.payment || 0) + 1;

  const ok = Math.random() < 0.9;
  const evt = ok
    ? mkEvt(prev, "PaymentAuthorized", { paymentId: crypto.randomUUID(), amount: agg?.amount || 0 })
    : mkEvt(prev, "PaymentFailed", { reason: "Card declined" });

  await OrderAgg.updateOne({ orderId }, { $set: { "attempts.payment": attempt } });
  await appendAndBroadcast(evt);

  if (ok) setTimeout(() => processShipping(evt).catch(console.error), backoff(1));
  else if (attempt < MAX_ATTEMPTS) {
    await appendAndBroadcast(mkEvt(prev, "ReleaseInventory"));
    setTimeout(() => processPayment(prev).catch(console.error), backoff(attempt + 1));
  } else await appendAndBroadcast(mkEvt(prev, "DLQ", { step: "payment", reason: "max attempts" }));
}

async function processShipping(prev) {
  const orderId = prev.data.orderId;
  const agg = await OrderAgg.findOne({ orderId });
  const attempt = (agg?.attempts?.shipping || 0) + 1;

  const ok = Math.random() < 0.97;
  const evt = ok
    ? mkEvt(prev, "OrderShipped", { trackingNo: "TRK-" + String(Math.random()).slice(2, 10) })
    : mkEvt(prev, "DLQ", { step: "shipping", reason: "label error" });

  await OrderAgg.updateOne({ orderId }, { $set: { "attempts.shipping": attempt } });
  await appendAndBroadcast(evt);

  if (!ok && attempt < MAX_ATTEMPTS) setTimeout(() => processShipping(prev).catch(console.error), backoff(attempt + 1));
}

app.locals.startWorkflow = async (orderId) => {
  setTimeout(() => processInventory(orderId).catch(console.error), backoff(1));
};

app.get("/", (_req, res) => res.send("Makeup Store API — No Docker/No Kafka"));
app.use("/api/orders", ordersRoute);
app.use("/api/users", usersRoute);

app.get("/healthz", (_req, res) => res.json({ ok: true }));

app.listen(process.env.PORT, () => console.log(`🚀 API on http://localhost:${process.env.PORT}`));
