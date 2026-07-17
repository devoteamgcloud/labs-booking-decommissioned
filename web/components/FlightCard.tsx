import Link from "next/link";
import type { Flight } from "@/lib/types";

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

export default function FlightCard({ flight }: { flight: Flight }) {
  return (
    <Link className="flight-card" href={`/flights/${flight.flight_id}`}>
      <div className="flight-card-main">
        <span className="flight-number">
          {flight.flight_number} · {flight.airline}
        </span>
        <span className="flight-route">
          {flight.origin} → {flight.destination}
        </span>
        <span className="flight-times">
          {formatDate(flight.travel_date)} · {formatTime(flight.departure_time)} –{" "}
          {formatTime(flight.arrival_time)}
        </span>
      </div>
      <div className="flight-fare">
        <span className="label">from</span>
        <span className="amount">
          {flight.currency} {Number(flight.base_fare).toFixed(2)}
        </span>
      </div>
    </Link>
  );
}
