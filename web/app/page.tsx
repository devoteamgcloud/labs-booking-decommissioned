import { getFlights } from "@/lib/api";
import FlightCard from "@/components/FlightCard";
import type { Flight } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: { route?: string; travel_date?: string };
}) {
  const route = searchParams.route?.trim() || undefined;
  const travel_date = searchParams.travel_date?.trim() || undefined;

  let flights: Flight[] = [];
  let loadError: string | null = null;
  try {
    flights = await getFlights({ route, travel_date });
  } catch (err) {
    loadError =
      err instanceof Error ? err.message : "Could not reach flights-service.";
  }

  return (
    <>
      <h1>Search flights</h1>

      <form className="search-form" method="GET">
        <label>
          Route (e.g. KUL-DPS)
          <input type="text" name="route" defaultValue={route} placeholder="KUL-DPS" />
        </label>
        <label>
          Travel date
          <input type="date" name="travel_date" defaultValue={travel_date} />
        </label>
        <button className="btn" type="submit">
          Search
        </button>
        {(route || travel_date) && (
          <a className="btn btn-secondary" href="/">
            Clear
          </a>
        )}
      </form>

      {loadError && (
        <div className="error-box">
          Unable to load flights right now ({loadError}). Please try again shortly.
        </div>
      )}

      {!loadError && flights.length === 0 && (
        <p className="empty-state">No flights found. Try clearing the filters.</p>
      )}

      {!loadError && flights.length > 0 && (
        <div className="flight-list">
          {flights.map((flight) => (
            <FlightCard key={flight.flight_id} flight={flight} />
          ))}
        </div>
      )}
    </>
  );
}
