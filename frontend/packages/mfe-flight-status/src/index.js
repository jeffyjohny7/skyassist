import FlightStatus from './FlightStatus';

// The contract every micro-frontend gives the shell. The shell knows this shape, never the internals.
export default {
  name: 'flight-status',
  title: 'My flight',
  icon: 'airplane-outline',
  roles: ['PASSENGER'],
  version: '1.0.0',
  Component: FlightStatus,
};
