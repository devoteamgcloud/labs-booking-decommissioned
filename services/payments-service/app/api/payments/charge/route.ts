import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import pool from "@/lib/db";

// POST /api/payments/charge  body { booking_id, amount, currency }
// -> { payment } (201). Creates a payments row with status='charged'.
// This endpoint does not verify the booking exists or de-duplicate charges —
// it simply records whatever charge booking-service asks it to record. When
// booking-service double-books a seat (the seeded race), it will call this
// endpoint twice for two different booking_ids, producing two charged rows.
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { booking_id, amount, currency } = (body ?? {}) as {
    booking_id?: string;
    amount?: number;
    currency?: string;
  };

  if (!booking_id || amount === undefined || amount === null) {
    return NextResponse.json(
      { error: "booking_id and amount are required" },
      { status: 400 }
    );
  }

  try {
    const payment_id = randomUUID();
    const { rows } = await pool.query(
      `INSERT INTO payments (payment_id, booking_id, amount, currency, status)
       VALUES ($1, $2, $3, $4, 'charged')
       RETURNING payment_id, booking_id, amount, currency, status, created_at`,
      [payment_id, booking_id, amount, currency || "MYR"]
    );
    return NextResponse.json({ payment: rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/payments/charge failed", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
