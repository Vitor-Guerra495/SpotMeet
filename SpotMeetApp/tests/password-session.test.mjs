import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonActions, StackRouter } from '@react-navigation/routers';
import { createScreen } from './helpers/screen-harness.mjs';
import { createAuth as createAuthProvider } from './helpers/auth-harness.mjs';

const session = {
  token: 'test-session', role: 'USER', name: 'Test User', email: 'user@example.com',
  userId: 1, emailVerified: true,
};

function createAuth() {
  return createAuthProvider(session);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

async function settings(respond, theme) {
  const auth = createAuth();
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true, auth: auth.value, theme,
    respond: request => request.options.method === 'GET'
      ? { body: { id: 1, name: 'Test User', email: 'user@example.com', preferredTheme: 'DARK', availabilityStatus: 'PRESENT' } }
      : respond?.(request) ?? { body: { success: true } },
  });
  await screen.waitForMenu();
  return { screen, auth };
}

async function fillPasswords(screen, current = 'Example1', next = 'Another2', confirm = next) {
  await screen.openSection('Segurança');
  screen.input('Digite sua senha atual').onChangeText(current);
  screen.input('Digite a nova senha').onChangeText(next);
  screen.input('Repita a nova senha').onChangeText(confirm);
}

function assertSignedOut(auth) {
  const value = auth.value();
  for (const field of ['token', 'role', 'name', 'email', 'userId', 'emailVerified']) assert.equal(value[field], null);
  assert.equal(value.isAuthenticated, false);
}

test('successful password change clears the actual session and resets to login without confirmation', async () => {
  const { screen, auth } = await settings();
  await fillPasswords(screen);
  await screen.press('Alterar Senha');
  const request = screen.requests.at(-1);
  assert.ok(request.url.endsWith('/users/me/password'));
  assert.equal(request.options.method, 'PUT');
  assert.equal(request.options.headers.Authorization, 'Bearer test-session');
  assert.deepEqual(request.body, { currentPassword: 'Example1', newPassword: 'Another2' });
  assertSignedOut(auth);
  assert.equal(screen.navigationEvents.length, 1);
  assert.equal(screen.navigationEvents[0].method, 'reset');
  assert.equal(screen.nativeAlerts.length, 0);
  const reset = screen.navigationEvents[0].args[0];
  assert.equal(reset.index, 0);
  assert.equal(reset.routes.length, 1);
  assert.equal(reset.routes[0].name, 'Auth');
  assert.equal(reset.routes[0].params.mode, 'login');
  assert.deepEqual(screen.alerts.at(-1), ['Sucesso', 'Senha alterada com sucesso. Entre novamente com a nova senha.']);
  for (const field of ['Digite sua senha atual', 'Digite a nova senha', 'Repita a nova senha']) {
    assert.equal(screen.input(field).value, '');
  }
  const router = StackRouter({ initialRouteName: 'Main' });
  const options = { routeNames: ['Auth', 'Main'], routeParamList: {}, routeGetIdList: {} };
  const next = router.getStateForAction(router.getInitialState(options), CommonActions.reset(reset), options);
  const state = router.getRehydratedState(next, options);
  assert.deepEqual(Array.from(state.routes, route => route.name), ['Auth']);
  assert.equal(router.getStateForAction(state, CommonActions.goBack(), options), null);
});

for (const status of [400, 401, 403, 500]) {
  test(`HTTP ${status} does not end the session or clear passwords`, async () => {
    const { screen, auth } = await settings(() => ({ ok: false, status, body: { message: 'Não foi possível alterar a senha.' } }));
    await fillPasswords(screen);
    await screen.press('Alterar Senha');
    assert.equal(auth.value().token, session.token);
    assert.equal(screen.navigationEvents.length, 0);
    assert.equal(screen.input('Digite sua senha atual').value, 'Example1');
    assert.equal(screen.input('Digite a nova senha').value, 'Another2');
    assert.ok(screen.inlineErrors().length > 0);
  });
}

for (const [label, current, next, confirm] of [
  ['missing current password', '', 'Another2', 'Another2'],
  ['weak new password', 'Example1', 'weak', 'weak'],
  ['different confirmation', 'Example1', 'Another2', 'Different3'],
  ['same password', 'Example1', 'Example1', 'Example1'],
]) {
  test(`${label} does not call the API or end the session`, async () => {
    const { screen, auth } = await settings();
    await fillPasswords(screen, current, next, confirm);
    await screen.press('Alterar Senha');
    assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 0);
    assert.equal(auth.value().token, session.token);
    assert.equal(screen.navigationEvents.length, 0);
  });
}

test('network failure preserves the authenticated session', async () => {
  const { screen, auth } = await settings(() => { throw new Error('Simulated network failure'); });
  await fillPasswords(screen);
  await screen.press('Alterar Senha');
  assert.equal(auth.value().token, session.token);
  assert.equal(screen.navigationEvents.length, 0);
  assert.ok(screen.inlineErrors().length > 0);
});

test('the session stays active until the backend confirms the password change', async () => {
  const waiting = deferred();
  const { screen, auth } = await settings(() => waiting.promise);
  await fillPasswords(screen);
  const pending = screen.press('Alterar Senha');
  assert.equal(auth.value().token, session.token);
  assert.equal(screen.navigationEvents.length, 0);
  waiting.resolve({ body: { success: true } });
  await pending;
  assertSignedOut(auth);
});

for (const failure of [false, true]) {
  test(`a late password ${failure ? 'failure' : 'success'} after unmount cannot affect a new login`, async () => {
    const waiting = deferred();
    const { screen, auth } = await settings(() => waiting.promise);
    await fillPasswords(screen);
    const pending = screen.press('Alterar Senha');
    // The biometric confirmation runs first; wait until the request is actually in flight.
    for (let i = 0; i < 20 && !screen.requests.some(request => request.url.endsWith('/password')); i++) await Promise.resolve();
    screen.unmount();
    auth.value().signOut();
    auth.value().signIn({ ...session, token: 'new-test-session', userId: 2, email: 'other@example.com' });
    if (failure) waiting.reject(new Error('Simulated late failure'));
    else waiting.resolve({ body: { success: true } });
    await pending;
    assert.equal(auth.value().token, 'new-test-session');
    assert.equal(auth.value().userId, 2);
    assert.equal(screen.navigationEvents.length, 0);
    assert.equal(screen.alerts.length, 0);
  });
}

test('manual logout keeps its confirmation and clears the same session', async () => {
  const { screen, auth } = await settings();
  await screen.press('Sair da conta');
  assert.equal(auth.value().token, session.token);
  assert.equal(screen.nativeAlerts.length, 0);
  assert.equal(screen.confirmations[0].confirmText, 'Sair');
  assert.equal(screen.confirmations[0].destructive, true);
  await screen.confirmations[0].onConfirm();
  assertSignedOut(auth);
  assert.equal(screen.navigationEvents[0].args[0].routes[0].name, 'Auth');
});

test('a pending email-change response cannot restore a token after password logout', async () => {
  const waiting = deferred();
  const { screen, auth } = await settings(request => request.url.endsWith('/email-change/complete')
    ? waiting.promise : { body: { success: true } });
  await screen.openProfile();
  await screen.press('Alterar');
  screen.codeInput().onChangeText('012345');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  await screen.press('Avançar para Etapa 2');
  const pendingEmail = screen.codeInput().onChangeText('654321');
  await fillPasswords(screen);
  await screen.press('Alterar Senha');
  const messageCount = screen.alerts.length;
  waiting.resolve({ body: { success: true, token: 'stale-test-session', newEmail: 'new@example.com' } });
  await pendingEmail;
  assertSignedOut(auth);
  assert.equal(screen.alerts.length, messageCount);
  assert.equal(screen.navigationEvents.length, 1);
});

test('a pending profile response cannot overwrite a different session after password logout', async () => {
  const waiting = deferred();
  const { screen, auth } = await settings(request => request.url.endsWith('/password')
    ? { body: { success: true } } : waiting.promise);
  await screen.openProfile();
  const pendingProfile = screen.press('Salvar Alterações');
  await fillPasswords(screen);
  await screen.press('Alterar Senha');
  auth.value().signIn({ ...session, token: 'new-test-session', userId: 2, name: 'Other User' });
  const messageCount = screen.alerts.length;
  waiting.resolve({ body: { id: 1, name: 'Old User', availabilityStatus: 'PRESENT', preferredTheme: 'DARK' } });
  await pendingProfile;
  assert.equal(auth.value().token, 'new-test-session');
  assert.equal(auth.value().userId, 2);
  assert.equal(auth.value().name, 'Other User');
  assert.equal(screen.alerts.length, messageCount);
});

test('finishing a status update after logout cannot update the new account', async () => {
  const waiting = deferred();
  const { screen, auth } = await settings(() => waiting.promise);
  const pendingStatus = screen.press('Status Ausente');
  await Promise.resolve();
  auth.value().signIn({ ...session, token: 'new-test-session', userId: 2, name: 'Other User' });
  const messageCount = screen.alerts.length;
  waiting.resolve({ body: { id: 1, name: 'Old User', availabilityStatus: 'AWAY', preferredTheme: 'LIGHT' } });
  await pendingStatus;
  assert.equal(auth.value().userId, 2);
  assert.equal(auth.value().name, 'Other User');
  assert.equal(screen.alerts.length, messageCount);
});
