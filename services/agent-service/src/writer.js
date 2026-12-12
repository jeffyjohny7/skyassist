import { config } from './config.js';

/**
 * Turns decided FACTS into a short, calm push message.
 * The optional LLM only chooses the words; the facts (vouchers, flights, times) were decided by rules.
 * Guardrails: only non-identifying facts are sent (first name, no PNR, no last name); the reply must name
 * the flight and any voucher amount, stay short and contain no links; otherwise the template is used.
 */
const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
export const clock = (iso, timeZone = config.timeZone) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
const duration = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const VOUCHER_WORD = { MEAL: 'meal', HOTEL: 'hotel' };

export function templateMessage(f) {
  const title = f.cancelled ? `${f.flightNo} is cancelled` : `${f.flightNo} delayed ${duration(f.delayMinutes)}`;
  const parts = [f.cancelled ? `Sorry, ${f.firstName}: ${f.flightNo} is cancelled.` : `${f.flightNo} now leaves at ${f.newDeparture}.`];
  if (f.vouchers.length) {
    const list = f.vouchers.map((v) => `${money(v.amount)} ${VOUCHER_WORD[v.type] ?? v.type.toLowerCase()}`).join(' and ');
    parts.push(`Your ${list} voucher${f.vouchers.length > 1 ? 's are' : ' is'} in the app.`);
  }
  const alt = f.alternatives[0];
  parts.push(alt ? `Earliest open seat: ${alt.flightNo} at ${alt.departs}. Tap Rebook to switch.` : 'We\'ll alert you when a seat opens on another flight.');
  return { title, body: parts.join(' ') };
}

const SYSTEM = `You write ONE push notification body for an airline passenger whose flight is disrupted.
Rules: use only the facts given; at most 2 sentences and 240 characters; calm, warm, practical;
mention the voucher amounts exactly as given if any; mention the first alternative flight and its time if any;
no links, no emojis, no promises not in the facts. Reply with the message text only.`;

export function passesGuardrails(text, f) {
  if (!text || text.length > 280 || /https?:|www\./i.test(text)) return false;
  if (!text.includes(f.flightNo)) return false;
  return f.vouchers.every((v) => text.replace(/,/g, '').includes(String(v.amount)));
}

// One request per provider; both return plain text or throw. Timeouts and failures fall back to the template.
const PROVIDERS = {
  openai: {
    key: () => config.openaiApiKey,
    model: () => config.openaiModel,
    async call({ apiKey, model, facts, fetchImpl, timeoutMs }) {
      const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          max_completion_tokens: 800, // room for reasoning models to think before the short reply
          messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(facts) }],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      return (await res.json()).choices?.[0]?.message?.content?.trim();
    },
  },
  anthropic: {
    key: () => config.anthropicApiKey,
    model: () => config.anthropicModel,
    async call({ apiKey, model, facts, fetchImpl, timeoutMs }) {
      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 200, system: SYSTEM, messages: [{ role: 'user', content: JSON.stringify(facts) }] }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
      return (await res.json()).content?.find((c) => c.type === 'text')?.text?.trim();
    },
  },
};

export async function writeMessage(facts, { provider = config.llmProvider, apiKey, model, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const fallback = templateMessage(facts);
  const p = provider === 'openai' ? PROVIDERS.openai : provider === 'anthropic' ? PROVIDERS.anthropic : null;
  const key = apiKey ?? p?.key();
  if (!p || !key) return { ...fallback, source: 'template' };
  try {
    const text = await p.call({ apiKey: key, model: model ?? p.model(), facts, fetchImpl, timeoutMs });
    if (!passesGuardrails(text, facts)) return { ...fallback, source: 'template', note: 'llm reply failed guardrails' };
    return { title: fallback.title, body: text, source: provider };
  } catch (err) {
    return { ...fallback, source: 'template', note: err.message };
  }
}
