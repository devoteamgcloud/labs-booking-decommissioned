import { notFound } from "next/navigation";
import Link from "next/link";
import { getFlightDetail } from "@/lib/api";
import BookingExperience from "@/components/BookingExperience";

export const dynamic = "force-dynamic";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit" });
}

// travel_date comes back from Postgres as an ISO timestamp (midnight UTC);
// only the date portion is meaningful here.
function formatDate(value: string): string {
  return value.slice(0, 10);
}

export default async function FlightDetailPage({
  params,
}: {
  params: { flightId: string };
}) {
  const detail = await getFlightDetail(params.flightId);
  if (!detail) notFound();

  const { flight, seats } = detail;

  return (
    <>
      <Link href="/" className="btn btn-secondary" style={{ marginBottom: 16, display: "inline-block" }}>
        ← Back to search
      </Link>

      <div className="flight-detail-header">
        <span className="flight-number">
          {flight.flight_number} · {flight.airline}
        </span>
        <h1>
          {flight.origin} → {flight.destination}
        </h1>
        <p className="flight-times">
          {formatDate(flight.travel_date)} · Departs {formatTime(flight.departure_time)} · Arrives{" "}
          {formatTime(flight.arrival_time)}
        </p>
        <p>
          Base fare: <strong>{flight.currency} {Number(flight.base_fare).toFixed(2)}</strong>
        </p>
      </div>

      <h2>Choose your seat</h2>
      <BookingExperience flight={flight} initialSeats={seats} />
    </>
  );
}
