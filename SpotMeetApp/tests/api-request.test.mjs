import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

// Loads the real apiRequest with a simulated network and clock.
function loadApi(fetch) {
  const timers = [];
  const meetings = loadModule('../src/utils/meetings.ts');
  const api = loadModule('../src/utils/apiRequest.ts', { '../config/api': { API_BASE_URL: 'http://servidor/api' }, './meetings': meetings }, {
    AbortController, fetch,
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].cleared = true; },
  });
  return { api, timers };
}

// A connection that never answers, like a stalled mobile network: it only ends when the app gives up.
const stalled = (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('Aborted'))));

test('a change without an answer stops after 30 seconds and asks to check before trying again', async () => {
  const { api, timers } = loadApi(stalled);
  const pending = api.apiRequest('token', '/meetings/1/polls', 'POST', { question: 'Aprovar o orçamento?' });
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 30000);
  timers[0].callback();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.status, 0);
  assert.equal(result.error, 'Sem resposta do servidor. Confira se a ação foi feita antes de tentar de novo.');
});

test('a read without connection keeps the message to try again', async () => {
  const { api } = loadApi(async () => { throw new Error('Network request failed'); });
  const result = await api.apiRequest('token', '/meetings/1/polls');
  assert.equal(result.error, 'Não foi possível conectar ao servidor. Tente novamente.');
});

test('an answer in time clears the limit and returns the body', async () => {
  const { api, timers } = loadApi(async () => ({ ok: true, status: 200, text: async () => '{"id":7}' }));
  const result = await api.apiRequest('token', '/meetings/1', 'PUT', { title: 'Reunião' });
  assert.equal(result.ok, true);
  assert.equal(result.data.id, 7);
  assert.equal(timers[0].cleared, true);
});

test('the server refusal of a repeated meeting reaches the person as sent', async () => {
  const message = 'Já existe uma reunião desta comissão com o mesmo título e horário. Confira a lista de reuniões.';
  const { api } = loadApi(async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ status: 409, message }) }));
  const result = await api.apiRequest('token', '/committees/1/meetings', 'POST', { title: 'Reunião' });
  assert.equal(result.status, 409);
  assert.equal(result.error, message);
});
