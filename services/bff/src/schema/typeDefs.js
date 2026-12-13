// The BFF's contract, designed around the three SCREENS (micro-frontends), not around database tables.
export const typeDefs = /* GraphQL */ `
  enum Role { PASSENGER OPS }
  enum FlightStatus { ON_TIME DELAYED BOARDING DEPARTED CANCELLED }
  enum SeatStatus { AVAILABLE HELD BOOKED }
  enum BagStage { CHECK_IN SECURITY LOADED ARRIVED }
  enum VoucherType { MEAL HOTEL }

  type OpsAlert {
    key: ID!
    alertname: String!
    severity: String!
    summary: String!
    description: String
    startsAt: String
  }

  type Flight {
    "Stable id: client caches key on it, and live events (seats.changed, trip.changed) refer to it"
    id: ID!
    flightNo: String!
    origin: String!
    destination: String!
    scheduledDep: String!
    estimatedDep: String!
    delayMinutes: Int!
    status: FlightStatus!
    gate: String
    seatsOpen: Int!
    soldOut: Boolean!
  }

  type Passenger { firstName: String!, lastName: String! }

  type Voucher {
    id: ID!
    code: String!
    type: VoucherType!
    amount: Float!
    currency: String!
    status: String!
    reason: String!
    flightNo: String!
    expiresAt: String!
  }

  type BagStep { stage: BagStage!, label: String!, status: String!, airport: String, location: String, scannedAt: String }
  type Bag { tag: ID!, flightNo: String!, weightKg: Float, currentStage: BagStage, steps: [BagStep!]! }
  type Notification { id: ID!, kind: String!, title: String!, body: String!, createdAt: String!, read: Boolean! }
  type Seat { seatNo: ID!, row: Int!, cabin: String!, status: SeatStatus! }

  "Where an answer came from, so the app can show the cache working."
  type CacheInfo { source: String!, latencyMs: Float! }
  type FlightList { items: [Flight!]!, cache: CacheInfo! }
  type SeatMap { flightNo: String!, seats: [Seat!]!, cache: CacheInfo! }
  type SeatHold { flightNo: String!, seatNo: String!, heldUntil: String! }

  "Flight Status screen: one request gathers Postgres (booking, vouchers) and MongoDB (bags, alerts)."
  type Trip {
    pnr: String!
    passenger: Passenger!
    seatNo: String!
    flight: Flight!
    vouchers: [Voucher!]!
    bags: [Bag!]!
    unreadNotifications: Int!
  }

  type AuthPayload { token: String!, expiresAt: String!, role: Role!, passenger: Passenger }

  type Query {
    "Flight Status MFE"
    myTrip: Trip!
    "Seat Rebooking MFE: other open flights on my route, with live seat counts"
    alternatives: FlightList!
    "Seat Rebooking MFE: seat map of one alternative flight"
    seatMap(flightNo: String!): SeatMap!
    "Baggage Tracker MFE"
    myBags: [Bag!]!
    notifications(limit: Int = 20): [Notification!]!

    "Staff only: departures board with live seat counts"
    flights: FlightList!

    "Staff only: alerts firing right now (Prometheus -> Alertmanager)"
    opsAlerts: [OpsAlert!]!
  }

  type Mutation {
    signIn(pnr: String!, lastName: String!): AuthPayload!
    holdSeat(flightNo: String!, seatNo: String!): SeatHold!
    confirmRebooking(flightNo: String!, seatNo: String!): Trip!
    markNotificationsRead(ids: [ID!]!): Int!

    "Staff only"
    opsSignIn(password: String!): AuthPayload!
    updateFlight(flightNo: String!, status: FlightStatus, delayMinutes: Int, gate: String): Flight!
    recordBagScan(tag: String!, stage: BagStage!, airport: String!, location: String): Bag
    redeemVoucher(code: String!): Voucher!
  }
`;
