import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const session = { token: 'verified-test-session', role: 'USER', name: 'Test User', email: 'user@example.com', userId: 1, emailVerified: true };
const verified = { success: true, message: 'Conta verificada com sucesso.', ...session };

test('registering and confirming the email signs in without retaining or resending the password', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'register' }, {
    effects: true, respond: request => ({ body: request.url.endsWith('/verify-email') ? verified : { success: true } }),
  });
  screen.input('Nome completo').onChangeText('Test User');
  screen.input('E-mail').onChangeText('  User@Example.com  ');
  screen.input('Senha').onChangeText('Example1');
  screen.input('Repita a senha').onChangeText('Example1');
  await screen.press('Criar Conta');
  assert.equal(screen.sessions.length, 0);
  await screen.codeInput().onChangeText('012345');
  assert.deepEqual(screen.sessions.map(value => ({ ...value })), [session]);
  assert.equal(screen.requests.length, 2);
  assert.deepEqual(screen.requests[1].body, { email: session.email, code: '012345' });
  assert.equal(screen.requests.some(request => request.url.endsWith('/auth/login')), false);
  assert.equal(screen.navigationEvents.length, 1);
  const reset = screen.navigationEvents[0];
  assert.equal(reset.method, 'reset');
  assert.deepEqual(JSON.parse(JSON.stringify(reset.args[0])), { index: 0, routes: [{ name: 'Main', params: { role: 'USER' } }] });
  assert.equal(screen.input('E-mail').value, '');
  assert.equal(screen.input('Senha').value, '');
});

test('a refused code cannot authenticate or change the navigation stack', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'verify', email: session.email }, {
    effects: true, respond: () => ({ ok: false, status: 400, body: { success: false, message: 'Código incorreto.' } }),
  });
  await screen.codeInput().onChangeText('012345');
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationEvents.length, 0);
  assert.ok(screen.inlineErrors().includes('Código incorreto.'));
});

for (const body of [
  { success: true, message: 'Conta verificada.' },
  { ...verified, token: '' },
  { ...verified, role: 'ORG_OWNER' },
  { ...verified, emailVerified: false },
  { ...verified, email: 'another@example.com' },
]) {
  test(`verification without a matching valid session cannot sign in (${JSON.stringify(body)})`, async () => {
    const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'verify', email: session.email }, {
      effects: true, respond: () => ({ body }),
    });
    await screen.codeInput().onChangeText('012345');
    assert.equal(screen.sessions.length, 0);
    assert.equal(screen.navigationEvents.length, 0);
    assert.ok(screen.text().includes('Entrar no SpotMeet'));
  });
}

test('an account confirmation received after leaving the form cannot sign in', async () => {
  let resolve;
  const response = new Promise(accept => { resolve = accept; });
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'verify', email: session.email }, {
    effects: true, respond: () => response,
  });
  const pending = screen.codeInput().onChangeText('012345');
  await screen.press('Voltar ao Login');
  resolve({ body: verified });
  await pending;
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationEvents.length, 0);
});

test('an account confirmation cannot replace a session started while the request was pending', async () => {
  const auth = createAuth();
  let resolve;
  const response = new Promise(accept => { resolve = accept; });
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'verify', email: session.email }, {
    effects: true, auth: auth.value, respond: () => response,
  });
  const pending = screen.codeInput().onChangeText('012345');
  auth.value().signIn({ ...session, token: 'other-session', userId: 2 });
  resolve({ body: verified });
  await pending;
  assert.equal(auth.value().token, 'other-session');
  assert.equal(screen.navigationEvents.length, 0);
});
