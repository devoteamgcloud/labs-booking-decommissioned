"use client";

import type { Seat } from "@/lib/types";

interface SeatRow {
  row: string;
  seats: Seat[];
}

function groupByRow(seats: Seat[]): SeatRow[] {
  const rows = new Map<string, Seat[]>();
  for (const seat of seats) {
    const match = seat.seat_no.match(/^(\d+)/);
    const rowKey = match ? match[1] : seat.seat_no;
    if (!rows.has(rowKey)) rows.set(rowKey, []);
    rows.get(rowKey)!.push(seat);
  }
  return Array.from(rows.entries())
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([row, s]) => ({
      row,
      seats: s.sort((x, y) => x.seat_no.localeCompare(y.seat_no)),
    }));
}

export default function SeatMap({
  seats,
  selectedSeatNo,
  onSelect,
  currency,
}: {
  seats: Seat[];
  selectedSeatNo: string | null;
  onSelect: (seat: Seat) => void;
  currency: string;
}) {
  const rows = groupByRow(seats);

  return (
    <div>
      <div className="seat-legend">
        <span>
          <span className="legend-swatch" style={{ background: "#fff" }} /> Available
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "#d9d9d9" }} /> Booked
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "#ff0000" }} /> Selected
        </span>
      </div>
      <div className="seat-map" data-testid="seat-map">
        {rows.map(({ row, seats: rowSeats }) => (
          <div className="seat-row" key={row}>
            <span className="seat-row-label">{row}</span>
            {rowSeats.map((seat) => {
              const booked = seat.status === "booked";
              const selected = seat.seat_no === selectedSeatNo;
              return (
                <button
                  key={seat.seat_id}
                  type="button"
                  className={`seat-btn${booked ? " booked" : ""}${selected ? " selected" : ""}`}
                  disabled={booked}
                  title={`${seat.seat_no} · ${seat.seat_class} · ${currency} ${seat.price}`}
                  data-testid={`seat-${seat.seat_no}`}
                  onClick={() => onSelect(seat)}
                >
                  {seat.seat_no}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
