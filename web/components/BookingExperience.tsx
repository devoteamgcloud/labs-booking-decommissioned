"use client";

import { useEffect, useState } from "react";
import SeatMap from "./SeatMap";
import type { Booking, Flight, Payment, Seat } from "@/lib/types";

type SubmitState =
  | { phase: "idle" }
  | { phase: "submitting" }
  | { phase: "success"; booking: Booking; payment?: Payment }
  | { phase: "error"; message: string };

export default function BookingExperience({
  flight,
  initialSeats,
}: {
  flight: Flight;
  initialSeats: Seat[];
}) {
  const [seats, setSeats] = useState(initialSeats);
  const [selectedSeat, setSelectedSeat] = useState<Seat | null>(null);
  const [passengerName, setPassengerName] = useState("");
  const [passengerEmail, setPassengerEmail] = useState("");
  const [fareType, setFareType] = useState("economy");
  const [submit, setSubmit] = useState<SubmitState>({ phase: "idle" });
  // Flips to true once this client component has mounted/hydrated. Exposed
  // as a data attribute purely as a deterministic readiness signal for
  // Playwright — without it, an automated click can land on the
  // server-rendered (but not-yet-interactive) seat button before React has
  // attached its event handlers, and the click silently does nothing.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  function handleSelectSeat(seat: Seat) {
    if (seat.status === "booked") return;
    setSelectedSeat(seat);
    setSubmit({ phase: "idle" });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSeat) return;

    setSubmit({ phase: "submitting" });
    try {
      const res = await fetch("/api/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flight_id: flight.flight_id,
          seat_no: selectedSeat.seat_no,
          passenger_name: passengerName,
          passenger_email: passengerEmail,
          fare_type: fareType,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        const message =
          res.status === 409
            ? "That seat was just booked by someone else. Please pick another seat."
            : data.error || `Booking failed (HTTP ${res.status}).`;
        setSubmit({ phase: "error", message });
        if (res.status === 409) {
          setSeats((prev) =>
            prev.map((s) =>
              s.seat_no === selectedSeat.seat_no ? { ...s, status: "booked" } : s
            )
          );
          setSelectedSeat(null);
        }
        return;
      }

      setSubmit({ phase: "success", booking: data.booking, payment: data.payment });
      setSeats((prev) =>
        prev.map((s) =>
          s.seat_no === selectedSeat.seat_no ? { ...s, status: "booked" } : s
        )
      );
    } catch (err) {
      setSubmit({
        phase: "error",
        message: err instanceof Error ? err.message : "Network error — please try again.",
      });
    }
  }

  if (submit.phase === "success") {
    const { booking, payment } = submit;
    return (
      <div className="confirmation-box" data-testid="booking-confirmation">
        <h2>Booking confirmed</h2>
        <dl className="confirmation-grid">
          <dt>Booking ID</dt>
          <dd data-testid="booking-id">{booking.booking_id}</dd>
          <dt>Flight</dt>
          <dd>
            {flight.flight_number} ({flight.origin} → {flight.destination})
          </dd>
          <dt>Seat</dt>
          <dd data-testid="booking-seat">{booking.seat_no}</dd>
          <dt>Passenger</dt>
          <dd>{booking.passenger_name}</dd>
          <dt>Amount charged</dt>
          <dd data-testid="booking-amount">
            {booking.currency} {Number(booking.amount).toFixed(2)}
          </dd>
          <dt>Payment status</dt>
          <dd data-testid="payment-status">
            <span className="status-pill">{payment?.status ?? "unknown"}</span>
          </dd>
        </dl>
        <a className="btn" href="/">
          Book another flight
        </a>
      </div>
    );
  }

  return (
    <div data-testid="booking-experience" data-hydrated={hydrated}>
      <SeatMap
        seats={seats}
        selectedSeatNo={selectedSeat?.seat_no ?? null}
        onSelect={handleSelectSeat}
        currency={flight.currency}
      />

      <div className="booking-panel">
        <h2>Passenger details</h2>

        {selectedSeat ? (
          <p>
            <span className="selected-seat-badge">
              Seat {selectedSeat.seat_no} · {flight.currency}{" "}
              {Number(selectedSeat.price).toFixed(2)}
            </span>
          </p>
        ) : (
          <p className="empty-state">Select an available seat above to continue.</p>
        )}

        {submit.phase === "error" && <div className="error-box">{submit.message}</div>}

        <form className="booking-form" onSubmit={handleSubmit}>
          <label>
            Full name
            <input
              type="text"
              required
              value={passengerName}
              onChange={(e) => setPassengerName(e.target.value)}
              disabled={!selectedSeat}
            />
          </label>
          <label>
            Email
            <input
              type="email"
              required
              value={passengerEmail}
              onChange={(e) => setPassengerEmail(e.target.value)}
              disabled={!selectedSeat}
            />
          </label>
          <label>
            Fare type
            <select
              value={fareType}
              onChange={(e) => setFareType(e.target.value)}
              disabled={!selectedSeat}
            >
              <option value="economy">Economy</option>
              <option value="premium">Premium</option>
            </select>
          </label>
          <button
            className="btn"
            type="submit"
            disabled={!selectedSeat || submit.phase === "submitting"}
          >
            {submit.phase === "submitting" ? "Booking…" : "Confirm & pay"}
          </button>
        </form>
      </div>
    </div>
  );
}
