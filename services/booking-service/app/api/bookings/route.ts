import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import pool from "@/lib/db";

const FLIGHTS_URL = process.env.FLIGHTS_URL || "http://localhost:3001";
const PAYMENTS_URL = process.env.PAYMENTS_URL || "http://localhost:3003";

interface CreateBookingBody {
  flight_id?: string;
  seat_no?: string;
  passenger_name?: string;
  passenger_email?: string;
  fare_type?: string;
  idempotency_key?: string;
}

// POST /api/bookings  body { flight_id, seat_no, passenger_name, passenger_email, fare_type, idempotency_key }
// -> { booking, payment } (201) or error.
export async function POST(request: Request) {
  let body: CreateBookingBody;
  try {
    body = (await request.json()) as CreateBookingBody;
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

  // Extract idempotency key from header or body
  const idempotencyKey = request.headers.get("x-idempotency-key") || body.idempotency_key || null;

  // --- Step 1: read seat availability from flights-service. ---------------
  let seat: { seat_id: string; flight_id: string; seat_no: string; seat_class: string; status: string; price: string };
  try {
    const seatRes = await fetch(
      `${FLIGHTS_URL}/api/flights/${encodeURIComponent(flight_id)}/seats/${encodeURIComponent(seat_no)}`
    );
    if (seatRes.status === 404) {
      return NextResponse.json({ error: "seat not found" }, { status: 404 });
    }
    if (!seatRes.ok) {
      return NextResponse.json({ error: "failed to check seat availability" }, { status: 502 });
    }
    const seatBody = (await seatRes.json()) as { seat: typeof seat };
    seat = seatBody.seat;
  } catch (err) {
    console.error("flights-service seat lookup failed", err);
    return NextResponse.json({ error: "flights-service unavailable" }, { status: 502 });
  }

  if (seat.status !== "available") {
    return NextResponse.json({ error: "seat is not available" }, { status: 409 });
  }

  const amount = seat.price ?? null;
  if (amount === null || amount === undefined) {
    return NextResponse.json({ error: "unable to determine fare amount" }, { status: 500 });
  }

  const booking_id = randomUUID();
  const currency = "MYR";
  const fareType = fare_type || seat.seat_class || "economy";

  // --- Step 2: INSERT booking row using a transaction and connection client. ---
  let booking;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (idempotencyKey) {
      const existingRes = await client.query(
        `SELECT booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status, created_at, updated_at, idempotency_key
         FROM bookings WHERE idempotency_key = $1`,
        [idempotencyKey]
      );
      if (existingRes.rows.length > 0) {
        await client.query("COMMIT");
        booking = existingRes.rows[0];
        const paymentRes = await client.query(
          `SELECT payment_id, booking_id, amount, currency, status, created_at
           FROM payments WHERE booking_id = $1`,
          [booking.booking_id]
        );
        const payment = paymentRes.rows[0] || null;
        return NextResponse.json({ booking, payment }, { status: 200 });
      }
    }

    const insertRes = await client.query(
      `INSERT INTO bookings
         (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'confirmed', $9)
       RETURNING booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status, created_at, updated_at, idempotency_key`,
      [booking_id, flight_id, seat_no, passenger_name, passenger_email, fareType, amount, currency, idempotencyKey]
    );
    await client.query("COMMIT");
    booking = insertRes.rows[0];
  } catch (err: any) {
    await client.query("ROLLBACK");
    if (err.code === "23505") {
      if (err.constraint === "uq_bookings_seat_confirmed") {
        return NextResponse.json({ error: "seat is not available" }, { status: 409 });
      }
      if (err.constraint === "uq_bookings_idempotency") {
        const existingRes = await pool.query(
          `SELECT booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status, created_at, updated_at, idempotency_key
           FROM bookings WHERE idempotency_key = $1`,
          [idempotencyKey]
        );
        const booking = existingRes.rows[0];
        const paymentRes = await pool.query(
          `SELECT payment_id, booking_id, amount, currency, status, created_at
           FROM payments WHERE booking_id = $1`,
          [booking.booking_id]
        );
        const payment = paymentRes.rows[0] || null;
        return NextResponse.json({ booking, payment }, { status: 200 });
      }
    }
    console.error("failed to insert booking within transaction", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  } finally {
    client.release();
  }

  // --- Step 3: charge via payments-service. ---------------------------------
  let payment;
  try {
    const chargeRes = await fetch(`${PAYMENTS_URL}/api/payments/charge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id, amount, currency }),
    });
    if (!chargeRes.ok) {
      return NextResponse.json({ error: "payment failed" }, { status: 502 });
    }
    const chargeBody = (await chargeRes.json()) as { payment: unknown };
    payment = chargeBody.payment;
  } catch (err) {
    console.error("payments-service charge failed", err);
    return NextResponse.json({ error: "payments-service unavailable" }, { status: 502 });
  }

  // --- Step 4: mark the seat booked in flights-service. ----------------------
  // Intentionally not checked for failure/409: by the time two racing
  // requests reach this step, both have already inserted a booking and
  // charged a payment above. One of these two calls may 409 here (the loser
  // of this particular race) but that does not undo the double booking or
  // the double charge already committed in steps 2-3 — which is exactly the
  // bug this lab demonstrates.
  try {
    await fetch(
      `${FLIGHTS_URL}/api/flights/${encodeURIComponent(flight_id)}/seats/${encodeURIComponent(seat_no)}/book`,
      { method: "POST" }
    );
  } catch (err) {
    console.error("flights-service mark-booked call failed", err);
  }

  return NextResponse.json({ booking, payment }, { status: 201 });
}

// GET /api/bookings?flight_id=&seat_no= -> { bookings: Booking[] }
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const flightId = searchParams.get("flight_id");
  const seatNo = searchParams.get("seat_no");

  const conditions: string[] = [];
  const values: string[] = [];

  if (flightId) {
    values.push(flightId);
    conditions.push(`flight_id = $${values.length}`);
  }
  if (seatNo) {
    values.push(seatNo);
    conditions.push(`seat_no = $${values.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const { rows } = await pool.query(
      `SELECT booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type,
              amount, currency, status, created_at, updated_at
       FROM bookings
       ${where}
       ORDER BY created_at`,
      values
    );
    return NextResponse.json({ bookings: rows });
  } catch (err) {
    console.error("GET /api/bookings failed", err);
    return NextResponse.json({ error: "internal server error" }, { status: 500 });
  }
}
