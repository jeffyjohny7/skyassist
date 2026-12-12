// Database rows use snake_case; the API speaks camelCase. One place does the translation.
export const toFlight = (r) => r && ({
  id: String(r.id), // stable id: GraphQL clients cache by it, and live (CDC) events carry it
  flightNo: r.flight_no,
  origin: r.origin,
  destination: r.destination,
  scheduledDep: r.scheduled_dep,
  estimatedDep: r.estimated_dep,
  delayMinutes: r.delay_minutes ?? 0,
  status: r.status,
  gate: r.gate,
  seatsOpen: r.seats_open,
  updatedAt: r.updated_at,
});

export const toSeat = (r) => ({ seatNo: r.seat_no, row: r.row_no, cabin: r.cabin, status: r.status });
