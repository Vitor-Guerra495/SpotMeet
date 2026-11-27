import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonActions, StackRouter } from '@react-navigation/routers';
import { createScreen } from './helpers/screen-harness.mjs';

const loginBody = {
  token: 'test-token',
  role: 'USER',
  name: 'Test User',
  email: 'user@example.com',
  userId: 1,
  emailVerified: true,
};

function auth(respond) {
  return createScreen('../src/screens/AuthScreen.tsx', { mode: 'login' }, { effects: true, respond });
}

function resetCalls(screen) {
  return screen.navigationEvents.filter(event => event.method === 'reset').map(event => event.args);
}

function plainNavigations(screen) {
  return screen.navigationEvents.filter(event => event.method === 'navigate');
}

function enterCredentials(screen) {
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
}

test('successful login resets the stack with Main as the single route', async () => {
  const screen = auth(() => ({ body: loginBody }));
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');

  const resets = resetCalls(screen);
  assert.equal(resets.length, 1);
  const stack = resets[0][0];
  assert.equal(stack.index, 0);
  assert.equal(stack.routes.length, 1);
  assert.equal(stack.routes[0].name, 'Main');
  assert.equal(stack.routes[0].params.role, 'USER');
  assert.deepEqual(Object.keys(stack.routes[0].params), ['role']);
  assert.equal(plainNavigations(screen).length, 0);
  assert.equal(screen.sessions.length, 1);
});

test('login keeps the administrator role in the reset route params', async () => {
  const screen = auth(() => ({ body: { ...loginBody, role: 'SYSADMIN' } }));
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');

  const resets = resetCalls(screen);
  assert.equal(resets.length, 1);
  assert.equal(resets[0][0].routes[0].params.role, 'SYSADMIN');
});

test('failed login does not touch the navigation stack', async () => {
  const screen = auth(() => ({ ok: false, status: 401, body: { error: 'BAD_CREDENTIALS', message: 'E-mail ou senha incorretos.' } }));
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('WrongPass1');
  await screen.press('Entrar no SpotMeet');

  assert.equal(screen.navigationCalls.length, 0);
  assert.equal(screen.sessions.length, 0);
});

test('unverified account goes to the verification screen without leaving Auth', async () => {
  const screen = auth(() => ({ ok: false, status: 403, body: { error: 'EMAIL_NOT_VERIFIED', message: 'Verifique seu e-mail para ativar sua conta.' } }));
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');

  assert.equal(resetCalls(screen).length, 0);
  assert.equal(plainNavigations(screen).length, 0);
  assert.equal(screen.sessions.length, 0);
  assert.ok(screen.text().includes('código'));
  assert.equal(screen.codeInput().value, '');
});

test('connection failure keeps the stack untouched', async () => {
  const screen = auth(() => { throw new Error('network down'); });
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');

  assert.equal(screen.navigationCalls.length, 0);
  assert.equal(screen.sessions.length, 0);
  assert.ok(screen.text().includes('Entrar no SpotMeet'));
  assert.equal(screen.input('E-mail').value, 'user@example.com');
  assert.ok(screen.inlineErrors().some(message => message.includes('Não foi possível conectar')));
});

for (const role of ['USER', 'ADMIN', 'SYSADMIN']) {
  test(`${role} cannot return to Auth or another authentication route after login`, async () => {
    const screen = auth(() => ({ body: { ...loginBody, role } }));
    enterCredentials(screen);
    await screen.press('Entrar no SpotMeet');

    const router = StackRouter({ initialRouteName: 'Auth' });
    const options = {
      routeNames: ['Auth', 'Register', 'VerifyEmail', 'ForgotPassword', 'ResetPassword', 'Main'],
      routeParamList: {}, routeGetIdList: {},
    };
    let state = router.getInitialState(options);
    for (const name of ['Register', 'ForgotPassword']) {
      state = router.getStateForAction(state, CommonActions.navigate(name), options);
    }
    assert.equal(state.routes.length, 3);
    assert.equal(screen.navigationEvents.length, 1);
    for (const event of screen.navigationEvents) {
      const action = event.method === 'reset'
        ? CommonActions.reset(event.args[0]) : CommonActions.navigate(...event.args);
      const next = router.getStateForAction(state, action, options);
      assert.ok(next, 'The installed router must accept the login action');
      state = router.getRehydratedState(next, options);
    }
    assert.deepEqual(Array.from(state.routes, route => route.name), ['Main']);
    assert.equal(state.index, 0);
    assert.equal(state.routes[0].params.role, role);
    assert.equal(router.getStateForAction(state, CommonActions.goBack(), options), null);
  });
}

test('invalid email does not request login or reset the stack', async () => {
  const screen = auth(() => ({ body: loginBody }));
  screen.input('E-mail').onChangeText('user@example');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');
  assert.equal(screen.requests.length, 0);
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationEvents.length, 0);
});

test('a login response after leaving the form cannot authenticate or reset navigation', async () => {
  let resolveResponse;
  const response = new Promise(resolve => { resolveResponse = resolve; });
  const screen = auth(() => response);
  enterCredentials(screen);
  const pending = screen.press('Entrar no SpotMeet');
  await screen.press('Não tem uma conta? Cadastre-se');
  resolveResponse({ body: loginBody });
  await pending;
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationEvents.length, 0);
  assert.equal(screen.input('Nome completo').value, '');
});

test('a login response after unmount cannot authenticate or reset navigation', async () => {
  let resolveResponse;
  const response = new Promise(resolve => { resolveResponse = resolve; });
  const screen = auth(() => response);
  enterCredentials(screen);
  const pending = screen.press('Entrar no SpotMeet');
  screen.unmount();
  resolveResponse({ body: loginBody });
  await pending;
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationEvents.length, 0);
});
