import { NextResponse } from "next/server";
import pool from "@/lib/db";

// GET /api/flights/:flightId -> { flight, seats }
export async function GET(
  _request: Request,
  { params }: { params: { flightId: string } }
) {
  const { flightId } = params;

  try {
    const flightRes = await pool.query(
      `SELECT flight_id, flight_number, airline, route, origin, destination,
              travel_date, departure_time, arrival_time, base_fare, currency, total_seats
       FROM flights WHERE flight_id = $1`,
      [flightId]
    );

    if (flightRes.rows.length === 0) {
      return NextResponse.json({ error: "flight not found" }, { status: 404 });
    }

    const seatsRes = await pool.query(
      `SELECT seat_id, flight_id, seat_no, seat_class, status, price
       FROM seats WHERE flight_id = $1 ORDER BY seat_no`,
      [flightId]
    );

    return NextResponse.json({ flight: flightRes.rows[0], seats: seatsRes.rows });
  } catch (err) {
    console.error(`GET /api/flights/${flightId} failed`, err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
