import { BFF_URL } from './config';
import { clearSession, getSession } from './session';

export class GqlError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

// Friendly words for the codes the BFF sends (the BFF never leaks internals; we never show raw errors).
const FRIENDLY = {
  SERVICE_UNAVAILABLE: 'We can\'t reach the airline right now. Try again in a moment.',
  NETWORK: 'You seem to be offline. Check your connection.',
};

/** POST a GraphQL operation to the BFF with the token in the Authorization header (never in the URL). */
export async function gql(query, variables = {}) {
  const token = getSession()?.token;
  let res;
  try {
    res = await fetch(`${BFF_URL}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new GqlError(FRIENDLY.NETWORK, 'NETWORK');
  }
  const body = await res.json().catch(() => ({}));
  const err = body.errors?.[0];
  if (err) {
    const code = err.extensions?.code ?? 'ERROR';
    if (token && ['TOKEN_EXPIRED', 'INVALID_TOKEN', 'UNAUTHENTICATED'].includes(code)) clearSession('expired');
    throw new GqlError(FRIENDLY[code] ?? err.message, code);
  }
  return body.data;
}
