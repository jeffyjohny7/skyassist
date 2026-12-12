import { GraphQLError } from 'graphql';
import { config } from './config.js';
import { upstreamDuration, circuitOpen } from './metrics.js';

const FAILURES_TO_OPEN = 5;
const OPEN_MS = 10_000;
const TIMEOUT_MS = 3_000;
// Business errors from the services that the app should see as-is (e.g. "seat taken").
const PASS_THROUGH = new Set([400, 401, 404, 409, 422]);

/**
 * HTTP client for one internal service:
 *  - sends the service token, the request id and (when acting for a passenger) their PNR
 *  - times out instead of hanging
 *  - circuit breaker: after 5 failures in a row, fail fast for 10 s instead of piling on
 */
export function createServiceClient(name, baseUrl, logger) {
  const breaker = { failures: 0, openUntil: 0 };

  return async function call(method, path, { body, pnr, reqId, route } = {}) {
    if (Date.now() < breaker.openUntil) {
      throw new GraphQLError(`${name} is temporarily unavailable. Try again in a moment.`, { extensions: { code: 'SERVICE_UNAVAILABLE' } });
    }
    const end = upstreamDuration.startTimer({ service: name, route: route ?? path });
    let res;
    try {
      res = await fetch(baseUrl + path, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-service-token': config.serviceToken,
          ...(reqId ? { 'x-request-id': reqId } : {}),
          ...(pnr ? { 'x-pnr': pnr } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      end({ status: 'network_error' });
      fail(err);
      throw new GraphQLError(`${name} is unreachable`, { extensions: { code: 'SERVICE_UNAVAILABLE' } });
    }
    end({ status: res.status });
    const data = await res.json().catch(() => ({}));

    if (res.status >= 500) {
      fail(new Error(`HTTP ${res.status}`));
      throw new GraphQLError(`${name} failed`, { extensions: { code: 'SERVICE_ERROR' } });
    }
    breaker.failures = 0;
    circuitOpen.set({ service: name }, 0);
    if (PASS_THROUGH.has(res.status)) {
      throw new GraphQLError(data.message ?? data.error ?? 'Request rejected', { extensions: { code: data.error ?? 'BAD_REQUEST' } });
    }
    return data;
  };

  function fail(err) {
    breaker.failures += 1;
    if (breaker.failures >= FAILURES_TO_OPEN) {
      breaker.openUntil = Date.now() + OPEN_MS;
      circuitOpen.set({ service: name }, 1);
      logger.warn({ service: name, err: err.message }, 'circuit breaker OPEN');
    }
  }
}
