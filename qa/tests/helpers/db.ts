// Direct Postgres access for QA fixtures/assertions — the tests need to
// reset a seat to a known-clean state before firing concurrent requests, and
// to count rows afterwards (that's the whole point of the exploit test).
import { Client } from "pg";

const DATABASE_URL =
  process.env.DATABASE_URL || "postgres://airasia:airasia@localhost:5432/airasia";

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Wipes any bookings/payments for (flightId, seatNo) and marks the seat
// 'available' again, so each test run starts from a clean, deterministic
// state regardless of what a previous run left behind.
export async function resetSeat(flightId: string, seatNo: string): Promise<void> {
  await withClient(async (client) => {
    await client.query(
      `DELETE FROM payments WHERE booking_id IN (
         SELECT booking_id FROM bookings WHERE flight_id = $1 AND seat_no = $2
       )`,
      [flightId, seatNo]
    );
    await client.query(`DELETE FROM bookings WHERE flight_id = $1 AND seat_no = $2`, [
      flightId,
      seatNo,
    ]);
    await client.query(
      `UPDATE seats SET status = 'available' WHERE flight_id = $1 AND seat_no = $2`,
      [flightId, seatNo]
    );
  });
}

export async function countConfirmedBookings(
  flightId: string,
  seatNo: string
): Promise<number> {
  return withClient(async (client) => {
    const res = await client.query(
      `SELECT COUNT(*)::int AS count FROM bookings
       WHERE flight_id = $1 AND seat_no = $2 AND status = 'confirmed'`,
      [flightId, seatNo]
    );
    return res.rows[0].count as number;
  });
}

export async function countChargedPayments(
  flightId: string,
  seatNo: string
): Promise<number> {
  return withClient(async (client) => {
    const res = await client.query(
      `SELECT COUNT(*)::int AS count FROM payments p
       JOIN bookings b ON b.booking_id = p.booking_id
       WHERE b.flight_id = $1 AND b.seat_no = $2 AND p.status = 'charged'`,
      [flightId, seatNo]
    );
    return res.rows[0].count as number;
  });
}
