import { NextResponse } from "next/server";
import pool from "@/lib/db";

// GET /api/bookings/:bookingId -> { booking }
export async function GET(
  _request: Request,
  { params }: { params: { bookingId: string } }
) {
  const { bookingId } = params;

  try {
    const { rows } = await pool.query(
      `SELECT booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type,
              amount, currency, status, created_at, updated_at
       FROM bookings WHERE booking_id = $1`,
      [bookingId]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: "booking not found" }, { status: 404 });
    }

    return NextResponse.json({ booking: rows[0] });
  } catch (err) {
    console.error(`GET /api/bookings/${bookingId} failed`, err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
