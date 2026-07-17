import { NextResponse } from "next/server";
import pool from "@/lib/db";

// POST /api/flights/:flightId/seats/:seatNo/book
// Marks the seat status='booked'. Returns 409 if the seat is already booked,
// 404 if it doesn't exist. Called by booking-service AFTER it has already
// inserted the booking row (see services/booking-service).
export async function POST(
  _request: Request,
  { params }: { params: { flightId: string; seatNo: string } }
) {
  const { flightId, seatNo } = params;

  try {
    const seatRes = await pool.query(
      `SELECT seat_id, flight_id, seat_no, seat_class, status, price
       FROM seats WHERE flight_id = $1 AND seat_no = $2`,
      [flightId, seatNo]
    );

    if (seatRes.rows.length === 0) {
      return NextResponse.json({ error: "seat not found" }, { status: 404 });
    }

    if (seatRes.rows[0].status === "booked") {
      return NextResponse.json({ error: "seat already booked" }, { status: 409 });
    }

    const updateRes = await pool.query(
      `UPDATE seats SET status = 'booked'
       WHERE flight_id = $1 AND seat_no = $2
       RETURNING seat_id, flight_id, seat_no, seat_class, status, price`,
      [flightId, seatNo]
    );

    return NextResponse.json({ seat: updateRes.rows[0] });
  } catch (err) {
    console.error(`POST /api/flights/${flightId}/seats/${seatNo}/book failed`, err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
