import { NextResponse } from "next/server";
import pool from "@/lib/db";

// GET /api/payments?booking_id= -> { payments: Payment[] }
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const bookingId = searchParams.get("booking_id");

  const conditions: string[] = [];
  const values: string[] = [];

  if (bookingId) {
    values.push(bookingId);
    conditions.push(`booking_id = $${values.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const { rows } = await pool.query(
      `SELECT payment_id, booking_id, amount, currency, status, created_at
       FROM payments
       ${where}
       ORDER BY created_at`,
      values
    );
    return NextResponse.json({ payments: rows });
  } catch (err) {
    console.error("GET /api/payments failed", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
