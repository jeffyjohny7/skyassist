import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passesGuardrails, templateMessage, writeMessage } from '../src/writer.js';

const facts = {
  firstName: 'Asha', flightNo: 'SA 101', cancelled: false, delayMinutes: 150, newDeparture: '21:30',
  vouchers: [{ type: 'MEAL', amount: 800 }], alternatives: [{ flightNo: 'SA 103', departs: '21:00', seatsOpen: 5 }],
};
const reply = (text, status = 200) => async () => ({ ok: status < 300, status, json: async () => ({ content: [{ type: 'text', text }] }) });
const openaiReply = (text) => async (url, init) => {
  openaiReply.last = { url, body: JSON.parse(init.body), auth: init.headers.authorization };
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }] }) };
};

test('template: delay with voucher and the earliest alternative', () => {
  const m = templateMessage(facts);
  assert.equal(m.title, 'SA 101 delayed 2 h 30 min');
  assert.match(m.body, /now leaves at 21:30/);
  assert.match(m.body, /₹800 meal voucher is in the app/);
  assert.match(m.body, /Earliest open seat: SA 103 at 21:00/);
});

test('template: cancelled, two vouchers, no alternatives', () => {
  const m = templateMessage({ ...facts, cancelled: true, vouchers: [{ type: 'MEAL', amount: 800 }, { type: 'HOTEL', amount: 4500 }], alternatives: [] });
  assert.equal(m.title, 'SA 101 is cancelled');
  assert.match(m.body, /₹800 meal and ₹4,500 hotel vouchers are in the app/);
  assert.match(m.body, /alert you when a seat opens/);
});

test('no API key -> template, no network call', async () => {
  let called = false;
  const m = await writeMessage(facts, { provider: 'none', fetchImpl: async () => { called = true; } });
  assert.equal(m.source, 'template');
  assert.equal(called, false);
});

test('LLM reply that keeps the facts is used', async () => {
  const text = 'SA 101 now leaves at 21:30, Asha. Your ₹800 meal voucher is ready, or switch to SA 103 at 21:00.';
  const m = await writeMessage(facts, { provider: 'anthropic', apiKey: 'k', fetchImpl: reply(text) });
  assert.equal(m.source, 'anthropic');
  assert.equal(m.body, text);
});

test('LLM reply that drops the voucher amount, adds a link, or errors -> template', async () => {
  for (const f of [reply('SA 101 is late, sorry!'), reply('SA 101: ₹800 voucher, see https://x.example'), reply('', 500)]) {
    const m = await writeMessage(facts, { provider: 'anthropic', apiKey: 'k', fetchImpl: f });
    assert.equal(m.source, 'template');
  }
  const m = await writeMessage(facts, { provider: 'anthropic', apiKey: 'k', fetchImpl: async () => { throw new Error('timeout'); } });
  assert.equal(m.source, 'template');
});

test('guardrails accept "₹4,500" for amount 4500', () => {
  assert.ok(passesGuardrails('SA 101 cancelled. ₹4,500 hotel voucher ready.', { flightNo: 'SA 101', vouchers: [{ amount: 4500 }] }));
});

test('OpenAI: chat completions with the key as a Bearer header and no PNR in the request', async () => {
  const text = 'SA 101 now leaves at 21:30. Your ₹800 meal voucher is ready; SA 103 at 21:00 has seats.';
  const m = await writeMessage(facts, { provider: 'openai', apiKey: 'sk-test', model: 'gpt-5.4-mini', fetchImpl: openaiReply(text) });
  assert.equal(m.source, 'openai');
  assert.equal(m.body, text);
  assert.equal(openaiReply.last.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(openaiReply.last.auth, 'Bearer sk-test');
  assert.equal(openaiReply.last.body.model, 'gpt-5.4-mini');
  assert.equal(openaiReply.last.body.messages[0].role, 'system');
  assert.ok(!JSON.stringify(openaiReply.last.body).includes('K7Q2ZP'));
});

test('OpenAI: a wrong model name (HTTP 404) falls back to the template', async () => {
  const m = await writeMessage(facts, { provider: 'openai', apiKey: 'sk', fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  assert.equal(m.source, 'template');
  assert.equal(m.note, 'OpenAI HTTP 404');
});
