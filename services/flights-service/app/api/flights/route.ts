import { NextResponse } from "next/server";
import pool from "@/lib/db";

// GET /api/flights — optional ?route=KUL-DPS&travel_date=2026-08-01
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const route = searchParams.get("route");
  const travelDate = searchParams.get("travel_date");

  const conditions: string[] = [];
  const values: string[] = [];

  if (route) {
    values.push(route);
    conditions.push(`route = $${values.length}`);
  }
  if (travelDate) {
    values.push(travelDate);
    conditions.push(`travel_date = $${values.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const { rows } = await pool.query(
      `SELECT flight_id, flight_number, airline, route, origin, destination,
              travel_date, departure_time, arrival_time, base_fare, currency, total_seats
       FROM flights
       ${where}
       ORDER BY flight_id`,
      values
    );
    return NextResponse.json({ flights: rows });
  } catch (err) {
    console.error("GET /api/flights failed", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
