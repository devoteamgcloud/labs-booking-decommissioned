import { test, expect } from "@playwright/test";
import { resetSeat, countConfirmedBookings, countChargedPayments } from "./helpers/db";

// A seat that is NOT one of the seed.sql "RACE-ERA DUPLICATE BOOKINGS" rows
// (those live on row 2 of each flight) — this test needs a seat that starts
// clean so the count it observes is caused ONLY by this run's concurrency.
const FLIGHT_ID = "AK6023-20260801";
const SEAT_NO = "5A";
const CONCURRENCY = 10;

test("concurrent bookings for the same seat must yield exactly one confirmed booking", async ({
  request,
}) => {
  await resetSeat(FLIGHT_ID, SEAT_NO);

  const fires = Array.from({ length: CONCURRENCY }, (_, i) =>
    request.post("/api/bookings", {
      data: {
        flight_id: FLIGHT_ID,
        seat_no: SEAT_NO,
        passenger_name: `Concurrent Passenger ${i + 1}`,
        passenger_email: `concurrent.passenger.${i + 1}@example.com`,
        fare_type: "economy",
      },
    })
  );

  await Promise.all(fires);

  const bookingCount = await countConfirmedBookings(FLIGHT_ID, SEAT_NO);
  const paymentCount = await countChargedPayments(FLIGHT_ID, SEAT_NO);

  // EXPECTED (post-fix) behavior: exactly one booking, one charge, no matter
  // how many concurrent requests raced for the seat. booking-service is
  // currently seeded with the pre-fix buggy flow (see
  // services/booking-service/app/api/bookings/route.ts) which has NO
  // transaction / lock / unique constraint guarding the read-then-write, so
  // this assertion is EXPECTED TO FAIL right now — that failure is the proof
  // the race condition is real, not simulated.
  expect(
    bookingCount,
    `double booking detected: expected 1 confirmed booking for ${FLIGHT_ID}/${SEAT_NO} ` +
      `after ${CONCURRENCY} concurrent POST /api/bookings requests, got ${bookingCount}. ` +
      `This proves the seeded TOCTOU race in booking-service (no transaction/lock/unique ` +
      `constraint between the seat-availability read and the booking insert).`
  ).toBe(1);

  expect(
    paymentCount,
    `double charge detected: expected 1 charged payment for ${FLIGHT_ID}/${SEAT_NO}, ` +
      `got ${paymentCount}.`
  ).toBe(1);
});
