import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';

const registerLink = 'Não tem uma conta? Cadastre-se';
const loginLink = 'Já tem uma conta? Entrar';
const recoveryLink = 'Esqueci minha senha';
const requestCode = 'Enviar Código por E-mail';

function auth(params = {}, respond) {
  return createScreen('../src/screens/AuthScreen.tsx', params, { effects: true, respond });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function expectEmptyLogin(screen) {
  assert.equal(screen.input('E-mail').value, '');
  assert.equal(screen.input('Senha').value, '');
}

function fillRegistration(screen, password = 'Example1') {
  screen.input('Nome completo').onChangeText('Test User');
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText(password);
  screen.input('Repita a senha').onChangeText(password);
}

async function leaveToLogin(screen, mode) {
  if (mode === 'reset') await screen.press('Voltar ao código de verificação');
  if (mode === 'otp' || mode === 'reset') await screen.press('E-mail errado? Alterar e-mail');
  await screen.press('Voltar ao Login');
}

test('leaving registration clears values and its password error', async () => {
  const screen = auth({ mode: 'register' });
  fillRegistration(screen, 'weak');
  await screen.press('Criar Conta');
  assert.ok(screen.inlineErrors().some(message => message.includes('6 caracteres')));
  await screen.press(loginLink);
  expectEmptyLogin(screen);
  await screen.press(registerLink);
  assert.equal(screen.input('Nome completo').value, '');
  assert.equal(screen.input('E-mail').value, '');
  assert.equal(screen.input('Senha').value, '');
  assert.equal(screen.text().includes('Mín. 6 caracteres'), false);
});

for (const mode of ['verify', 'forgot', 'otp', 'reset']) {
  test(`leaving ${mode} clears the shared email and password`, async () => {
    const screen = auth({ mode, email: 'user@example.com', devCode: '012345', token: '012345' });
    if (mode === 'reset') {
      screen.input('Digite sua nova senha').onChangeText('Example1');
      screen.input('Repita a nova senha').onChangeText('Example1');
      await screen.pressIcon('eye');
      await screen.pressIcon('eye');
    }
    await leaveToLogin(screen, mode);
    expectEmptyLogin(screen);
    assert.equal(screen.activeTimers(), 0);
  });
}

test('registration keeps the email needed for verification, then clears it on success', async () => {
  const screen = auth({ mode: 'register' }, () => ({ body: { success: true, devCode: '012345' } }));
  fillRegistration(screen);
  await screen.press('Criar Conta');
  assert.equal(screen.input('seu.email@exemplo.com').value, 'user@example.com');
  assert.equal(screen.codeInput().value, '');
  await screen.codeInput().onChangeText('012345');
  expectEmptyLogin(screen);
  await screen.press(registerLink);
  assert.equal(screen.input('Nome completo').value, '');
  assert.equal(screen.input('Senha').value, '');
});

test('recovery keeps its email and code until success and clears all fields afterwards', async () => {
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, () => ({ body: { success: true, devCode: '012345' } }));
  await screen.press(requestCode);
  assert.equal(screen.codeInput().value, '');
  await screen.codeInput().onChangeText('012345');
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.input('Repita a nova senha').onChangeText('Example1');
  await screen.pressIcon('eye');
  await screen.pressIcon('eye');
  assert.equal(screen.input('Digite sua nova senha').secureTextEntry, false);
  assert.equal(screen.input('Repita a nova senha').secureTextEntry, false);
  await screen.press('Atualizar Senha');
  assert.equal(screen.requests[2].body.email, 'user@example.com');
  assert.equal(screen.requests[2].body.token, '012345');
  expectEmptyLogin(screen);
  assert.equal(screen.activeTimers(), 0);
  await screen.press(recoveryLink);
  assert.equal(screen.input('seu.email@exemplo.com').value, '');
  screen.input('seu.email@exemplo.com').onChangeText('another@example.com');
  await screen.press(requestCode);
  await screen.codeInput().onChangeText('012345');
  assert.equal(screen.input('Digite sua nova senha').value, '');
  assert.equal(screen.input('Repita a nova senha').value, '');
  assert.equal(screen.input('Digite sua nova senha').secureTextEntry, true);
  assert.equal(screen.input('Repita a nova senha').secureTextEntry, true);
});

test('the existing-account dialog clears registration when choosing login', async () => {
  const screen = auth({ mode: 'register' }, () => ({ ok: false, status: 409, body: { message: 'Conta existente.' } }));
  fillRegistration(screen);
  await screen.press('Criar Conta');
  assert.equal(screen.confirmations.length, 1);
  screen.confirmations[0].onConfirm();
  expectEmptyLogin(screen);
});

test('changing the recovery email preserves the address and clears the old code', async () => {
  const screen = auth({ mode: 'otp', email: 'user@example.com', token: '012345' }, () => ({ body: { success: true } }));
  screen.codeInput().onChangeText('01234');
  await screen.press('E-mail errado? Alterar e-mail');
  assert.equal(screen.input('seu.email@exemplo.com').value, 'user@example.com');
  screen.input('seu.email@exemplo.com').onChangeText('another@example.com');
  await screen.press(requestCode);
  assert.equal(screen.requests[0].body.email, 'another@example.com');
  assert.equal(screen.codeInput().value, '');
});

test('a failed verification keeps the code for correction and retry', async () => {
  const screen = auth({ mode: 'otp', email: 'user@example.com', token: '012345' },
    () => ({ ok: false, status: 400, body: { message: 'Código incorreto.' } }));
  await screen.codeInput().onChangeText('012345');
  assert.equal(screen.codeInput().value, '012345');
  assert.deepEqual(screen.inlineErrors(), ['Código incorreto.']);
});

for (const mode of ['register', 'forgot']) {
  test(`a late ${mode} response cannot reopen an abandoned form`, async () => {
    const waiting = deferred();
    const screen = auth({ mode, email: 'user@example.com' }, () => waiting.promise);
    if (mode === 'register') fillRegistration(screen);
    const pending = screen.press(mode === 'register' ? 'Criar Conta' : requestCode);
    assert.equal(screen.requests.length, 1);
    await screen.press(mode === 'register' ? loginLink : 'Voltar ao Login');
    await screen.press(registerLink);
    screen.input('Nome completo').onChangeText('New User');
    screen.input('E-mail').onChangeText('new@example.com');
    waiting.resolve({ body: { success: true, devCode: '012345' } });
    await pending;
    assert.equal(screen.input('Nome completo').value, 'New User');
    assert.equal(screen.input('E-mail').value, 'new@example.com');
    assert.equal(screen.alerts.length, 0);
  });
}

test('changing email while a code is being checked ignores the old result', async () => {
  const waiting = deferred();
  const screen = auth({ mode: 'otp', email: 'user@example.com', token: '012345' }, () => waiting.promise);
  const pending = screen.codeInput().onChangeText('012345');
  await screen.press('E-mail errado? Alterar e-mail');
  waiting.resolve({ body: { success: true } });
  await pending;
  assert.equal(screen.input('seu.email@exemplo.com').value, 'user@example.com');
  assert.ok(screen.text().includes(requestCode));
});

test('an old failed request cannot show an error in the next form', async () => {
  const waiting = deferred();
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, () => waiting.promise);
  const pending = screen.press(requestCode);
  await screen.press('Voltar ao Login');
  waiting.reject(new Error('Simulated network failure'));
  await pending;
  expectEmptyLogin(screen);
  assert.equal(screen.alerts.length, 0);
});

test('finishing an old request cannot stop the loading state of a new request', async () => {
  const first = deferred();
  const second = deferred();
  let requestCount = 0;
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, () => (++requestCount === 1 ? first.promise : second.promise));
  const oldRequest = screen.press(requestCode);
  await screen.press('Voltar ao Login');
  await screen.press(recoveryLink);
  screen.input('seu.email@exemplo.com').onChangeText('another@example.com');
  const newRequest = screen.press(requestCode);
  newRequest.catch(() => {});
  try {
    first.resolve({ body: { success: true, devCode: '012345' } });
    await oldRequest;
    assert.equal(screen.button(requestCode).disabled, true);
    assert.equal(screen.alerts.length, 0);
  } finally {
    second.resolve({ body: { success: true, devCode: '654321' } });
    await Promise.allSettled([oldRequest, newRequest]);
  }
  await newRequest;
  assert.equal(screen.codeInput().value, '');
});

test('a late login result cannot authenticate after starting another form', async () => {
  const waiting = deferred();
  const screen = auth({}, () => waiting.promise);
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  const pending = screen.press('Entrar no SpotMeet');
  await screen.press(registerLink);
  waiting.resolve({ body: { token: 'test-session', email: 'user@example.com', role: 'USER' } });
  await pending;
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationCalls.length, 0);
  assert.equal(screen.input('Nome completo').value, '');
});

test('an old existing-account dialog cannot close a newly started form', async () => {
  const screen = auth({ mode: 'register' }, () => ({ ok: false, status: 409, body: { message: 'Conta existente.' } }));
  fillRegistration(screen);
  await screen.press('Criar Conta');
  const oldConfirmation = screen.confirmations[0];
  await screen.press(loginLink);
  await screen.press(registerLink);
  screen.input('Nome completo').onChangeText('New User');
  oldConfirmation.onConfirm();
  assert.equal(screen.input('Nome completo').value, 'New User');
});

test('an external return to login clears the previous form', async () => {
  const screen = auth({ mode: 'reset', email: 'user@example.com', token: '012345' });
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.updateParams({ mode: 'login' });
  expectEmptyLogin(screen);
});

test('responses after unmount do not show messages or navigate', async () => {
  const waiting = deferred();
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, () => waiting.promise);
  const pending = screen.press(requestCode);
  screen.unmount();
  waiting.resolve({ body: { success: true, devCode: '012345' } });
  await pending;
  assert.equal(screen.alerts.length, 0);
  assert.equal(screen.navigationCalls.length, 0);
});

for (const [mode, action] of [
  ['verify', 'Confirmar e Ativar Conta'],
  ['verify', 'Reenviar código por E-mail'],
  ['reset', 'Atualizar Senha'],
]) {
  test(`a late ${action} result cannot restore data or feedback after leaving`, async () => {
    const waiting = deferred();
    const screen = auth({ mode: mode === 'reset' ? 'otp' : mode, email: 'user@example.com' }, request =>
      request.url.endsWith('/verify-recovery-code') ? { body: { success: true } } : waiting.promise);
    let pending;
    if (mode === 'reset') {
      await screen.codeInput().onChangeText('012345');
      screen.input('Digite sua nova senha').onChangeText('Example1');
      screen.input('Repita a nova senha').onChangeText('Example1');
      pending = screen.press(action);
    } else if (action === 'Confirmar e Ativar Conta') {
      pending = screen.codeInput().onChangeText('012345');
    } else {
      screen.codeInput().onChangeText('01234');
      pending = screen.press(action);
    }
    await leaveToLogin(screen, mode);
    waiting.resolve({ body: { success: true, devCode: '654321' } });
    await pending;
    expectEmptyLogin(screen);
    assert.equal(screen.alerts.length, 0);
    assert.equal(screen.activeTimers(), 0);
  });
}

test('successful login clears local credentials while preserving the authenticated session', async () => {
  const screen = auth({}, () => ({ body: {
    token: 'test-session', role: 'USER', email: 'user@example.com', name: 'Test User',
  } }));
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');
  expectEmptyLogin(screen);
  assert.equal(screen.sessions.length, 1);
  assert.equal(screen.sessions[0].email, 'user@example.com');
  assert.equal(screen.navigationCalls.length, 1);
  assert.equal(screen.navigationEvents[0].method, 'reset');
  const stack = screen.navigationCalls[0][0];
  assert.equal(stack.routes.length, 1);
  assert.equal(stack.routes[0].name, 'Main');
});

test('registration asks for the password confirmation and sends nothing when it differs', async () => {
  const screen = auth({ mode: 'register' });
  screen.input('Nome completo').onChangeText('Test User');
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Criar Conta');
  assert.equal(screen.requests.length, 0);
  screen.input('Repita a senha').onChangeText('Example2');
  await screen.press('Criar Conta');
  assert.equal(screen.requests.length, 0);
  assert.ok(screen.inlineErrors().some(message => message.includes('não coincide')));
  screen.input('Repita a senha').onChangeText('Example1');
  await screen.press('Criar Conta');
  assert.equal(screen.requests.length, 1);
  assert.deepEqual(screen.requests[0].body, { name: 'Test User', email: 'user@example.com', password: 'Example1' });
});
