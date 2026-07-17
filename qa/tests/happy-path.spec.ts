import { test, expect } from "@playwright/test";
import { resetSeat } from "./helpers/db";

const FLIGHT_ID = "AK6023-20260801";
const SEAT_NO = "6A";

test("a single booking request succeeds end-to-end", async ({ request }) => {
  await resetSeat(FLIGHT_ID, SEAT_NO);

  const res = await request.post("/api/bookings", {
    data: {
      flight_id: FLIGHT_ID,
      seat_no: SEAT_NO,
      passenger_name: "Happy Path Passenger",
      passenger_email: "happy.path@example.com",
      fare_type: "economy",
    },
  });

  expect(res.status()).toBe(201);
  const body = await res.json();

  expect(body.booking).toBeDefined();
  expect(body.booking.flight_id).toBe(FLIGHT_ID);
  expect(body.booking.seat_no).toBe(SEAT_NO);
  expect(body.booking.status).toBe("confirmed");
  expect(Number(body.booking.amount)).toBeGreaterThan(0);

  expect(body.payment).toBeDefined();
  expect(body.payment.status).toBe("charged");
  expect(body.payment.booking_id).toBe(body.booking.booking_id);

  // Booking is retrievable by id afterwards.
  const getRes = await request.get(`/api/bookings/${body.booking.booking_id}`);
  expect(getRes.status()).toBe(200);
  const getBody = await getRes.json();
  expect(getBody.booking.booking_id).toBe(body.booking.booking_id);
});
