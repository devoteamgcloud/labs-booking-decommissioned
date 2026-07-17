// Shared shapes — field names mirror the contract exactly (see CONTRACT.md).

export interface Flight {
  flight_id: string;
  flight_number: string;
  airline: string;
  route: string;
  origin: string;
  destination: string;
  travel_date: string;
  departure_time: string;
  arrival_time: string;
  base_fare: string;
  currency: string;
  total_seats: number;
}

export interface Seat {
  seat_id: string;
  flight_id: string;
  seat_no: string;
  seat_class: string;
  status: "available" | "booked";
  price: string;
}

export interface Booking {
  booking_id: string;
  flight_id: string;
  seat_no: string;
  passenger_name: string;
  passenger_email: string;
  fare_type: string;
  amount: string;
  currency: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  payment_id: string;
  booking_id: string;
  amount: string;
  currency: string;
  status: string;
  created_at: string;
}

export interface BookingRequestBody {
  flight_id: string;
  seat_no: string;
  passenger_name: string;
  passenger_email: string;
  fare_type: string;
}
