import { scanMessage } from '../policy.js';
import { actions } from '../metrics.js';

/**
 * Bag watcher. Trigger: a new scan in MongoDB.
 *  - every scan -> a short alert for the owner ("Bag on board")
 *  - a LOADED scan on a flight the passenger is no longer booked on -> mismatch alert (ground staff act)
 */
export function createBagAgent({ booking, baggage, logger }) {
  return async function onBagScan(env) {
    const scan = env.after;
    if (env.op !== 'c' || !scan?.pnr) return { skipped: 'not a new scan' };
    const [title, body] = scanMessage(scan);
    await baggage('POST', '/api/notifications', { body: { pnr: scan.pnr, kind: 'BAG', title, body, dedupeKey: `scan:${scan.scanId}` } });
    actions.inc({ agent: 'bags', action: 'scan_alert', result: 'sent' });

    if (scan.stage === 'LOADED') {
      const mine = await booking('GET', '/api/me/booking', { pnr: scan.pnr });
      if (mine?.flight?.flightNo && mine.flight.flightNo !== scan.flightNo) {
        await baggage('POST', '/api/notifications', {
          body: {
            pnr: scan.pnr, kind: 'BAG', title: 'Bag on a different flight',
            body: `Bag ${scan.tag} was loaded on ${scan.flightNo}, but you're booked on ${mine.flight.flightNo}. Ground staff have been alerted.`,
            dedupeKey: `mismatch:${scan.scanId}`,
          },
        });
        actions.inc({ agent: 'bags', action: 'mismatch_alert', result: 'sent' });
        logger.warn({ tag: scan.tag, loadedOn: scan.flightNo, bookedOn: mine.flight.flightNo }, 'bag loaded on the wrong flight');
        return { tag: scan.tag, mismatch: true };
      }
    }
    return { tag: scan.tag, stage: scan.stage };
  };
}
