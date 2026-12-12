import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueToken, readUser, requirePassenger, requireOps } from '../src/auth.js';

test('a token round-trips and carries the PNR', async () => {
  const { token } = await issueToken({ subject: 1, role: 'PASSENGER', pnr: 'K7Q2ZP', name: 'Asha' }, 60);
  const user = await readUser(`Bearer ${token}`);
  assert.equal(user.pnr, 'K7Q2ZP');
  assert.equal(requirePassenger({ user }), 'K7Q2ZP');
});

test('tampered or missing tokens are refused', async () => {
  const { token } = await issueToken({ subject: 1, role: 'PASSENGER', pnr: 'K7Q2ZP' }, 60);
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.equal((await readUser(`Bearer ${tampered}`)).error, 'INVALID_TOKEN');
  assert.equal(await readUser(undefined), null);
  assert.throws(() => requirePassenger({ user: null }), /Sign in/);
});

test('passengers cannot use staff actions', async () => {
  const { token } = await issueToken({ subject: 1, role: 'PASSENGER', pnr: 'K7Q2ZP' }, 60);
  const user = await readUser(`Bearer ${token}`);
  assert.throws(() => requireOps({ user }), /Staff only/);
});
