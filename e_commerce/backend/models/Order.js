import mongoose from "mongoose";

const TimelineSchema = new mongoose.Schema(
  { type: String, at: { type: String, default: () => new Date().toISOString() } },
  { _id: false }
);

const OrderAggregateSchema = new mongoose.Schema(
  {
    orderId: { type: String, unique: true, index: true },

    userName: { type: String, index: true },
    itemName: { type: String },

    // NEW: keep original (pre-discount) and current (post-discount) amounts
    amountOriginal: { type: Number, default: 0 },
    amount: { type: Number, default: 0 },

    status: {
      type: String,
      enum: ["CREATED", "INV_RESERVED", "INV_FAILED", "PAY_AUTH", "PAY_FAILED", "SHIPPED", "CANCELLED", "DLQ"],
      default: "CREATED"
    },
    timeline: [TimelineSchema],
    lastInput: {},
    attempts: { type: Object, default: {} },

    userFeatures: { type: Object, default: {} }
  },
  { timestamps: true }
);
  
const EventSchema = new mongoose.Schema(
  {
    meta: {
      eventId: { type: String, unique: true, index: true },
      correlationId: String,
      causationId: String,
      timestamp: String,
      version: String
    },
    type: String,
    key: String,
    data: {}
  },
  { timestamps: true }
);

const IdempotencySchema = new mongoose.Schema(
  { eventId: { type: String, unique: true, index: true }, processedAt: Date },
  { timestamps: true }
);

export const OrderAgg = mongoose.model("OrderAgg", OrderAggregateSchema);
export const EventLog = mongoose.model("EventLog", EventSchema);
export const Dedupe = mongoose.model("Dedupe", IdempotencySchema);
