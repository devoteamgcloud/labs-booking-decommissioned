import { NextResponse } from "next/server";
import { createBooking } from "@/lib/api";
import type { BookingRequestBody } from "@/lib/types";

// POST /api/book — the ONLY route the browser calls to create a booking.
// This is a thin proxy to booking-service's POST /api/bookings: it keeps
// BOOKING_URL server-side only (never shipped to the client bundle) and
// gives the browser a same-origin endpoint, avoiding CORS entirely.
export async function POST(request: Request) {
  let body: BookingRequestBody;
  try {
    body = (await request.json()) as BookingRequestBody;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { flight_id, seat_no, passenger_name, passenger_email, fare_type } = body;
  if (!flight_id || !seat_no || !passenger_name || !passenger_email) {
    return NextResponse.json(
      { error: "flight_id, seat_no, passenger_name, passenger_email are required" },
      { status: 400 }
    );
  }

  const result = await createBooking({
    flight_id,
    seat_no,
    passenger_name,
    passenger_email,
    fare_type: fare_type || "economy",
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ booking: result.booking, payment: result.payment }, { status: 201 });
}
