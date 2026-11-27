import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen, loadModule } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const session = { token: 'test-session', role: 'USER', name: 'Test User', email: 'user@example.com', userId: 1 };
const baseUrl = 'https://api.example.com/api';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function fetchWorld(respond = () => new Response('{}', { status: 401 })) {
  const requests = [];
  const world = {
    async fetch(input, init) {
      requests.push({ input, init });
      return respond(input, init);
    },
  };
  const { installSessionFetch } = loadModule('../src/utils/sessionFetch.ts', {}, {
    globalThis: world, URL, Headers,
  });
  return { world, requests, installSessionFetch };
}

function interceptor(respond) {
  const auth = createAuth(session);
  const network = fetchWorld(respond);
  const expired = [];
  const api = { url: baseUrl };
  const restore = network.installSessionFetch(() => api.url, auth.value().getSession, snapshot => {
    expired.push(snapshot);
    auth.value().signOut();
  });
  return { ...network, auth, expired, api, restore };
}

test('protected API 401 clears the current session while preserving the response body', async () => {
  const setup = interceptor(() => new Response('{"message":"Unauthorized"}', { status: 401 }));
  const response = await setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { message: 'Unauthorized' });
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.expired.length, 1);
  setup.restore();
});

for (const status of [200, 400, 403, 404, 409, 429, 500, 503]) {
  test(`HTTP ${status} does not expire a session`, async () => {
    const setup = interceptor(() => new Response('{}', { status }));
    await setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
    assert.equal(setup.auth.value().token, session.token);
    assert.equal(setup.expired.length, 0);
    setup.restore();
  });
}

for (const url of [
  `${baseUrl}/auth/login`, `${baseUrl}/auth/register`, `${baseUrl}/auth/verify-email`,
  `${baseUrl}/auth/forgot-password`, `${baseUrl}/auth/verify-recovery-code`, `${baseUrl}/auth/reset-password`,
  `${baseUrl}/auth/resend-verification`, 'https://other.example.com/api/users/me',
  'https://api.example.com/api-other/users/me', 'https://api.example.com/actuator/health',
]) {
  test(`401 from ${url} does not end the authenticated session`, async () => {
    const setup = interceptor();
    await setup.world.fetch(url, { headers: { Authorization: `Bearer ${session.token}` } });
    assert.equal(setup.expired.length, 0);
    assert.equal(setup.auth.value().token, session.token);
    setup.restore();
  });
}

test('a request without the current bearer token cannot log out the current account', async () => {
  const setup = interceptor();
  for (const headers of [undefined, {}, { Authorization: 'Bearer other-token' }, { Authorization: 'Basic test' }]) {
    await setup.world.fetch(`${baseUrl}/users/me`, { headers });
  }
  assert.equal(setup.expired.length, 0);
  setup.restore();
});

test('Headers, header tuples, Request and URL are supported without rewriting credentials', async () => {
  for (const input of ['headers', 'tuples', 'request', 'url']) {
    const setup = interceptor();
    let target = `${baseUrl}/users/me`;
    let options = { headers: new Headers({ authorization: `Bearer ${session.token}` }) };
    if (input === 'tuples') options.headers = [['authorization', `Bearer ${session.token}`]];
    if (input === 'request') { target = new Request(target, options); options = undefined; }
    if (input === 'url') target = new URL(target);
    await setup.world.fetch(target, options);
    assert.equal(setup.expired.length, 1);
    assert.equal(setup.requests[0].init, options);
    if (input === 'request') assert.equal(setup.requests[0].input, target);
    setup.restore();
  }
});

test('network failure is propagated without clearing the session', async () => {
  const failure = new Error('Network request failed');
  const setup = interceptor(() => { throw failure; });
  await assert.rejects(setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } }), error => error === failure);
  assert.equal(setup.expired.length, 0);
  setup.restore();
});

test('parallel 401 responses expire a session once', async () => {
  const waiting = deferred();
  const setup = interceptor(() => waiting.promise);
  const first = setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  const second = setup.world.fetch(`${baseUrl}/organizations`, { headers: { Authorization: `Bearer ${session.token}` } });
  waiting.resolve(new Response('{}', { status: 401 }));
  await Promise.all([first, second]);
  assert.equal(setup.expired.length, 1);
  setup.restore();
});

for (const token of ['another-session', session.token]) {
  test(`an old 401 cannot clear a new login even with token ${token}`, async () => {
    const waiting = deferred();
    const setup = interceptor(() => waiting.promise);
    const pending = setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
    setup.auth.value().signIn({ ...session, token, email: 'new@example.com' });
    waiting.resolve(new Response('{}', { status: 401 }));
    await pending;
    assert.equal(setup.expired.length, 0);
    assert.equal(setup.auth.value().email, 'new@example.com');
    setup.restore();
  });
}

test('an old 401 cannot clear a session with the replacement email token', async () => {
  const waiting = deferred();
  const setup = interceptor(() => waiting.promise);
  const pending = setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  setup.auth.value().updateSession({ token: 'new-email-session', email: 'new@example.com' });
  waiting.resolve(new Response('{}', { status: 401 }));
  await pending;
  assert.equal(setup.expired.length, 0);
  assert.equal(setup.auth.value().token, 'new-email-session');
  setup.restore();
});

test('a response from a previous API host cannot expire the new host session', async () => {
  const waiting = deferred();
  const setup = interceptor(() => waiting.promise);
  const pending = setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  setup.api.url = 'https://new.example.com/api';
  waiting.resolve(new Response('{}', { status: 401 }));
  await pending;
  assert.equal(setup.expired.length, 0);
  setup.restore();
});

test('aborted and uninstalled requests cannot expire a session', async () => {
  for (const reason of ['abort', 'uninstall']) {
    const waiting = deferred();
    const setup = interceptor(() => waiting.promise);
    const controller = new AbortController();
    const pending = setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` }, signal: controller.signal });
    if (reason === 'abort') controller.abort();
    else setup.restore();
    waiting.resolve(new Response('{}', { status: 401 }));
    await pending;
    assert.equal(setup.expired.length, 0);
    setup.restore();
  }
});

test('auth mutations are synchronous and old callbacks cannot restore a previous session', () => {
  const auth = createAuth(session);
  const previous = auth.value();
  const firstVersion = previous.getSession().version;
  previous.signOut();
  assert.equal(previous.getSession().token, null);
  assert.ok(previous.getSession().version > firstVersion);
  previous.updateSession({ token: 'stale-session', name: 'Old User' });
  assert.equal(auth.value().token, null);
  auth.value().signIn({ ...session, token: 'new-session', name: 'New User' });
  previous.updateSession({ token: 'stale-session', name: 'Old User' });
  assert.equal(auth.value().token, 'new-session');
  assert.equal(auth.value().name, 'New User');
});

function guard(respond, initialSession = session, ready = true, initialState = 'active') {
  const auth = createAuth(initialSession);
  const network = fetchWorld(respond ?? (() => new Response('{}', { status: 200 })));
  const refs = [];
  const effects = [];
  const queue = [];
  let index = 0;
  let timerId = 0;
  const intervals = new Map();
  const timeouts = new Map();
  const alerts = [];
  const navigationEvents = [];
  let stateListener;
  let readyListener;
  const api = { API_BASE_URL: baseUrl };
  const navigationRef = {
    isReady: () => ready,
    resetRoot: state => navigationEvents.push(JSON.parse(JSON.stringify(state))),
    addListener(event, callback) {
      assert.equal(event, 'ready');
      readyListener = callback;
      return () => { readyListener = undefined; };
    },
  };
  const react = {
    useRef(initial) { return refs[index++] ??= { current: initial }; },
    useEffect(callback, dependencies) {
      const current = index++;
      const previous = effects[current];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        queue.push(() => {
          previous?.cleanup?.();
          effects[current] = { dependencies, cleanup: callback() };
        });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const appState = {
    currentState: initialState,
    addEventListener(event, callback) {
      assert.equal(event, 'change');
      stateListener = callback;
      return { remove() { stateListener = undefined; } };
    },
  };
  const { default: SessionGuard } = loadModule('../src/components/auth/SessionGuard.tsx', {
    react, 'react-native': { AppState: appState },
    '../../context/AuthContext': { useAuth: auth.value },
    '../../config/api': api,
    '../../utils/alerts': { showAlert: (...args) => alerts.push(args) },
    '../../utils/sessionFetch': { installSessionFetch: network.installSessionFetch },
  }, {
    fetch: (...args) => network.world.fetch(...args), AbortController,
    setInterval(callback, delay) { const id = ++timerId; intervals.set(id, { callback, delay }); return id; },
    clearInterval(id) { intervals.delete(id); },
    setTimeout(callback, delay) { const id = ++timerId; timeouts.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timeouts.delete(id); },
  });
  function render() { index = 0; SessionGuard({ navigationRef }); queue.splice(0).forEach(callback => callback()); }
  render();
  return {
    ...network, auth, alerts, navigationEvents, intervals, timeouts, api, render,
    async tick() { await Promise.all([...intervals.values()].map(timer => timer.callback())); },
    timeout(delay) {
      for (const [id, timer] of timeouts) if (timer.delay === delay) { timeouts.delete(id); timer.callback(); }
    },
    state(next) { appState.currentState = next; stateListener?.(next); },
    ready() { ready = true; readyListener?.(); },
    unmount() { effects.forEach(effect => effect?.cleanup?.()); },
    hasStateListener: () => stateListener !== undefined,
  };
}

test('the active root checks every 15 seconds without consuming or updating profile data', async () => {
  const setup = guard(() => new Response('{"name":"Different Name"}', { status: 200 }));
  assert.equal(setup.intervals.size, 1);
  assert.equal([...setup.intervals.values()][0].delay, 15000);
  assert.equal(setup.requests.length, 0);
  await setup.tick();
  assert.equal(setup.requests.length, 1);
  assert.equal(setup.requests[0].input, `${baseUrl}/users/me`);
  assert.equal(setup.requests[0].init.headers.Authorization, `Bearer ${session.token}`);
  assert.equal(setup.auth.value().name, session.name);
  assert.equal(setup.alerts.length, 0);
  setup.unmount();
});

test('root 401 clears all auth fields, resets the stack and displays the agreed text once', async () => {
  const setup = guard(() => new Response('{}', { status: 401 }));
  await setup.tick();
  setup.render();
  setup.timeout(0);
  const current = setup.auth.value();
  for (const field of ['token', 'role', 'email', 'name', 'userId', 'emailVerified']) assert.equal(current[field], null);
  assert.equal(setup.navigationEvents.length, 1);
  assert.deepEqual(setup.navigationEvents[0], { index: 0, routes: [{ name: 'Auth', params: { mode: 'login' } }] });
  assert.deepEqual(setup.alerts, [['Sessão encerrada', 'Sua sessão foi encerrada. Entre novamente.']]);
  assert.equal(setup.intervals.size, 0);
  assert.equal(setup.hasStateListener(), false);
  setup.unmount();
});

test('background polling stops and returning to foreground checks immediately', async () => {
  const setup = guard();
  setup.state('background');
  assert.equal(setup.intervals.size, 0);
  await setup.tick();
  assert.equal(setup.requests.length, 0);
  setup.state('active');
  assert.equal(setup.requests.length, 1);
  assert.equal(setup.intervals.size, 1);
  setup.state('active');
  assert.equal(setup.intervals.size, 1);
  setup.unmount();
});

test('an in-flight background check is aborted and does not block the new foreground check', async () => {
  const first = deferred();
  let count = 0;
  const setup = guard(() => ++count === 1 ? first.promise : new Response('{}', { status: 200 }));
  const pending = setup.tick();
  setup.state('background');
  assert.equal(setup.requests[0].init.signal.aborted, true);
  setup.state('active');
  assert.equal(setup.requests.length, 2);
  first.resolve(new Response('{}', { status: 401 }));
  await pending;
  assert.equal(setup.auth.value().token, session.token);
  assert.equal(setup.navigationEvents.length, 0);
  setup.unmount();
});

test('polling never overlaps and network timeout does not cause logout', async () => {
  const setup = guard((input, init) => new Promise((resolve, reject) =>
    init.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true })));
  const pending = setup.tick();
  await setup.tick();
  assert.equal(setup.requests.length, 1);
  setup.timeout(10000);
  await pending;
  assert.equal(setup.auth.value().token, session.token);
  const retry = setup.tick();
  assert.equal(setup.requests.length, 2);
  setup.unmount();
  await retry;
  assert.equal(setup.intervals.size, 0);
  assert.equal(setup.timeouts.size, 0);
});

test('without a login or while backgrounded the guard sends no checks', async () => {
  for (const [initialSession, state] of [[null, 'active'], [session, 'background']]) {
    const setup = guard(undefined, initialSession, true, state);
    await setup.tick();
    assert.equal(setup.requests.length, 0);
    assert.equal(setup.intervals.size, 0);
    setup.unmount();
  }
});

test('navigation reset waits for readiness and ignores a later login', async () => {
  for (const newLogin of [false, true]) {
    const setup = guard(() => new Response('{}', { status: 401 }), session, false);
    await setup.tick();
    assert.equal(setup.navigationEvents.length, 0);
    if (newLogin) setup.auth.value().signIn({ ...session, token: 'new-session' });
    setup.ready();
    setup.timeout(0);
    assert.equal(setup.navigationEvents.length, newLogin ? 0 : 1);
    assert.equal(setup.alerts.length, newLogin ? 0 : 1);
    setup.unmount();
  }
});

test('polling after an email token replacement uses only the current token', async () => {
  const setup = guard();
  setup.auth.value().updateSession({ token: 'new-email-session' });
  setup.render();
  await setup.tick();
  assert.equal(setup.intervals.size, 1);
  assert.equal(setup.requests[0].init.headers.Authorization, 'Bearer new-email-session');
  setup.unmount();
});

test('guard cleanup restores fetch, timers and listeners', async () => {
  const setup = guard();
  setup.unmount();
  assert.equal(setup.hasStateListener(), false);
  assert.equal(setup.intervals.size, 0);
  await setup.world.fetch(`${baseUrl}/users/me`, { headers: { Authorization: `Bearer ${session.token}` } });
  assert.equal(setup.auth.value().token, session.token);
  assert.equal(setup.navigationEvents.length, 0);
});

test('the real password screen leaves 401 handling to the root without a duplicate message', async () => {
  const setup = guard((input, init) => new Response(JSON.stringify(init.method === 'GET'
    ? { name: session.name, email: session.email, preferredTheme: 'DARK' } : {}),
  { status: init.method === 'GET' ? 200 : 401 }));
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true, auth: setup.auth.value, apiBaseUrl: baseUrl,
    fetch: (...args) => setup.world.fetch(...args),
  });
  await screen.waitForMenu();
  await screen.openSection('Segurança');
  screen.input('Digite sua senha atual').onChangeText('Example1');
  screen.input('Digite a nova senha').onChangeText('Another2');
  screen.input('Repita a nova senha').onChangeText('Another2');
  await screen.press('Alterar Senha');
  setup.timeout(0);
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.navigationEvents.length, 1);
  assert.equal(screen.navigationEvents.length, 0);
  assert.equal(screen.alerts.length, 0);
  assert.deepEqual(setup.alerts, [['Sessão encerrada', 'Sua sessão foi encerrada. Entre novamente.']]);
  screen.unmount();
  setup.unmount();
});

test('a late real admin reset response cannot log out a new session after root expiration', async () => {
  const waiting = deferred();
  const setup = guard(input => input.endsWith('/system/reset') ? waiting.promise : new Response('{}', { status: 401 }),
    { ...session, role: 'SYSADMIN' });
  const screen = createScreen('../src/screens/admin/AdminControlsScreen.tsx', {}, {
    effects: true, focus: true, auth: setup.auth.value, apiBaseUrl: baseUrl, fetch: (...args) => setup.world.fetch(...args),
  });
  await screen.press('Executar Reset Total do Sistema');
  screen.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET');
  const pending = screen.press('Executar Reset');
  await setup.tick();
  setup.auth.value().signIn({ ...session, token: 'new-session', name: 'New User' });
  waiting.resolve(new Response('{"success":true}', { status: 200 }));
  await pending;
  setup.timeout(0);
  assert.equal(setup.auth.value().token, 'new-session');
  assert.equal(setup.navigationEvents.length, 1);
  assert.equal(screen.navigationEvents.length, 0);
  assert.equal(screen.alerts.length, 0);
  assert.equal(setup.alerts.length, 0);
  screen.unmount();
  setup.unmount();
});
