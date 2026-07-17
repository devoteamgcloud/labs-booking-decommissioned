import { NextResponse } from "next/server";
import pool from "@/lib/db";

// GET /api/flights/:flightId/seats/:seatNo -> { seat } (404 if none)
export async function GET(
  _request: Request,
  { params }: { params: { flightId: string; seatNo: string } }
) {
  const { flightId, seatNo } = params;

  try {
    const { rows } = await pool.query(
      `SELECT seat_id, flight_id, seat_no, seat_class, status, price
       FROM seats WHERE flight_id = $1 AND seat_no = $2`,
      [flightId, seatNo]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: "seat not found" }, { status: 404 });
    }

    return NextResponse.json({ seat: rows[0] });
  } catch (err) {
    console.error(`GET /api/flights/${flightId}/seats/${seatNo} failed`, err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
