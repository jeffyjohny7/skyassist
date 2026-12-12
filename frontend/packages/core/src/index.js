export { BFF_URL, LIVE_URL } from './config';
export { gql, GqlError } from './gql';
export { getSession, setSession, clearSession, useSession } from './session';
export { LiveProvider, useLiveStatus, useLiveEvent } from './live';
export { useQuery, useDebounced } from './hooks';
export { navigate, onNavigate } from './bus';
export const maskPnr = (pnr) => (pnr ? `${pnr.slice(0, 2)}${'•'.repeat(Math.max(0, pnr.length - 2))}` : '');
