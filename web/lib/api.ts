// Server-side only helpers — these run in Server Components / Route Handlers,
// never shipped to the browser, so it's safe to read the plain (non
// NEXT_PUBLIC_) service base URLs here. The browser never talks to
// flights-service / booking-service directly; it only ever calls this Next
// app's own routes (server components render server-side, and the booking
// form posts to our own /api/book route handler, which proxies to
// booking-service). See web/README section in the task report for details.
import type { Flight, Seat, Booking, Payment, BookingRequestBody } from "./types";

const FLIGHTS_URL = process.env.FLIGHTS_URL || "http://localhost:3001";
const BOOKING_URL = process.env.BOOKING_URL || "http://localhost:3002";

export async function getFlights(params: {
  route?: string;
  travel_date?: string;
}): Promise<Flight[]> {
  const qs = new URLSearchParams();
  if (params.route) qs.set("route", params.route);
  if (params.travel_date) qs.set("travel_date", params.travel_date);
  const url = `${FLIGHTS_URL}/api/flights${qs.toString() ? `?${qs.toString()}` : ""}`;

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`flights-service returned ${res.status}`);
  }
  const body = (await res.json()) as { flights: Flight[] };
  return body.flights;
}

export async function getFlightDetail(
  flightId: string
): Promise<{ flight: Flight; seats: Seat[] } | null> {
  const res = await fetch(`${FLIGHTS_URL}/api/flights/${encodeURIComponent(flightId)}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`flights-service returned ${res.status}`);
  }
  return (await res.json()) as { flight: Flight; seats: Seat[] };
}

export interface CreateBookingResult {
  ok: boolean;
  status: number;
  booking?: Booking;
  payment?: Payment;
  error?: string;
}

// Used by the /api/book route handler (server-side), which the browser calls.
export async function createBooking(
  body: BookingRequestBody
): Promise<CreateBookingResult> {
  try {
    const res = await fetch(`${BOOKING_URL}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as {
      booking?: Booking;
      payment?: Payment;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.error || "booking failed" };
    }
    return { ok: true, status: res.status, booking: data.booking, payment: data.payment };
  } catch (err) {
    console.error("booking-service unavailable", err);
    return { ok: false, status: 502, error: "booking-service unavailable" };
  }
}
