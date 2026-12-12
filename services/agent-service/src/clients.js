import { config } from './config.js';

export class ServiceError extends Error {
  constructor(status, code, path) {
    super(`${status} ${code} on ${path}`);
    this.status = status;
    this.code = code;
    // 4xx = our request is wrong (retrying won't help); 5xx / network = the other side is struggling.
    this.retriable = !status || status >= 500;
  }
}

/** Service-to-service HTTP: service token, 3 s timeout, 2 quick retries on network/5xx errors. */
export function createClient(baseUrl, { token = config.serviceToken, fetchImpl = fetch, retries = 2 } = {}) {
  return async function call(method, path, { body, pnr } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const res = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            'x-service-token': token,
            ...(pnr ? { 'x-pnr': pnr } : {}), // identity in a header, never in the URL
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(3000),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new ServiceError(res.status, data.error ?? 'ERROR', path);
        return data;
      } catch (err) {
        const e = err instanceof ServiceError ? err : new ServiceError(0, err.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', path);
        if (!e.retriable || attempt >= retries) throw e;
        await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
      }
    }
  };
}

export const booking = createClient(config.bookingUrl);
export const baggage = createClient(config.baggageUrl);
