import { NextResponse } from "next/server";
import pool from "@/lib/db";

// POST /api/payments/refund  body { booking_id } -> { payment } (status='refunded')
// Refunds the most recent 'charged' payment for the given booking_id.
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { booking_id } = (body ?? {}) as { booking_id?: string };

  if (!booking_id) {
    return NextResponse.json({ error: "booking_id is required" }, { status: 400 });
  }

  try {
    const { rows } = await pool.query(
      `UPDATE payments SET status = 'refunded'
       WHERE payment_id = (
         SELECT payment_id FROM payments
         WHERE booking_id = $1 AND status = 'charged'
         ORDER BY created_at DESC
         LIMIT 1
       )
       RETURNING payment_id, booking_id, amount, currency, status, created_at`,
      [booking_id]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "no charged payment found for booking_id" },
        { status: 404 }
      );
    }

    return NextResponse.json({ payment: rows[0] });
  } catch (err) {
    console.error("POST /api/payments/refund failed", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
