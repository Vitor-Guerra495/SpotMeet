import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const session = { token: 'test-session', role: 'USER', userId: 1, name: 'Test User', email: 'user@example.com' };
const deferred = () => { let resolve; const promise = new Promise(accept => { resolve = accept; }); return { promise, resolve }; };

function createTheme(respond) {
  const auth = createAuth(session);
  const hooks = [];
  const effects = [];
  let index = 0;
  let pending = [];
  const requests = [];
  const react = {
    createContext: () => ({ Provider: 'ThemeProvider' }),
    createElement: (type, props) => ({ type, props }),
    useState(initial) {
      const slot = index++;
      if (!(slot in hooks)) hooks[slot] = typeof initial === 'function' ? initial() : initial;
      return [hooks[slot], next => { hooks[slot] = typeof next === 'function' ? next(hooks[slot]) : next; }];
    },
    useRef(initial) { const slot = index++; return hooks[slot] ??= { current: initial }; },
    useCallback(callback, dependencies) {
      const slot = index++;
      const previous = hooks[slot];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        hooks[slot] = { callback, dependencies };
      }
      return hooks[slot].callback;
    },
    useEffect(callback, dependencies) {
      const slot = index++;
      const previous = effects[slot];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects[slot] = { dependencies };
        pending.push(callback);
      }
    },
  };
  const { ThemeProvider } = loadModule('../src/context/ThemeContext.tsx', {
    react, './AuthContext': { useAuth: auth.value },
    '../config/api': { API_BASE_URL: 'https://api.example.com' },
  }, {
    console: { warn() { assert.fail('Unexpected console warning'); } },
    async fetch(url, options) {
      requests.push({ url, ...options });
      const body = await respond(requests.at(-1), requests.length);
      return { ok: true, json: async () => body };
    },
  });
  const value = () => { index = 0; return ThemeProvider({ children: null }).props.value; };
  const flushEffects = () => { value(); const queue = pending; pending = []; queue.forEach(callback => callback()); };
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  flushEffects();
  return { auth, value, flushEffects, settle, requests };
}

test('a delayed profile theme cannot overwrite a newer local preview', async () => {
  const response = deferred();
  const setup = createTheme(() => response.promise);
  await setup.value().setTheme('LIGHT', false);
  response.resolve({ preferredTheme: 'DARK' });
  await setup.settle();
  assert.equal(setup.value().theme, 'LIGHT');
  assert.equal(setup.requests.length, 1);
  assert.equal(setup.requests[0].method, 'GET');
});

test('a theme response from the previous account cannot change the new account theme', async () => {
  const response = deferred();
  const setup = createTheme((_, count) => count === 1 ? response.promise : { preferredTheme: 'DARK' });
  setup.auth.value().signOut();
  setup.auth.value().signIn({ ...session, token: 'other-test-session', userId: 2 });
  setup.flushEffects();
  await setup.settle();
  response.resolve({ preferredTheme: 'LIGHT' });
  await setup.settle();
  assert.equal(setup.value().theme, 'DARK');
  assert.equal(setup.requests[1].headers.Authorization, 'Bearer other-test-session');
});

test('a response issued before a JWT replacement cannot override the current session', async () => {
  const response = deferred();
  const setup = createTheme((_, count) => count === 1 ? response.promise : { preferredTheme: 'DARK' });
  setup.auth.value().updateSession({ token: 'updated-test-session', email: 'new@example.com' });
  setup.flushEffects();
  await setup.settle();
  response.resolve({ preferredTheme: 'LIGHT' });
  await setup.settle();
  assert.equal(setup.value().theme, 'DARK');
  assert.equal(setup.requests[1].headers.Authorization, 'Bearer updated-test-session');
});

test('logout returns to the default theme and an old response cannot restore it', async () => {
  const response = deferred();
  const setup = createTheme(() => response.promise);
  await setup.value().setTheme('LIGHT', false);
  setup.auth.value().signOut();
  setup.flushEffects();
  assert.equal(setup.value().theme, 'DARK');
  response.resolve({ preferredTheme: 'LIGHT' });
  await setup.settle();
  assert.equal(setup.value().theme, 'DARK');
});

test('a transient theme read failure keeps the current local choice', async () => {
  const setup = createTheme(() => { throw new TypeError('Simulated network failure'); });
  await setup.value().setTheme('LIGHT', false);
  await setup.settle();
  assert.equal(setup.value().theme, 'LIGHT');
});

test('an unsupported theme received from the API is ignored', async () => {
  const setup = createTheme(() => ({ preferredTheme: 'OTHER' }));
  await setup.settle();
  assert.equal(setup.value().theme, 'DARK');
});

test('theme callbacks captured before a new login cannot update or request the previous account', async () => {
  const setup = createTheme(() => ({ preferredTheme: 'DARK' }));
  await setup.settle();
  const old = setup.value();
  setup.auth.value().signOut();
  setup.auth.value().signIn({ ...session, token: 'other-test-session', userId: 2 });
  setup.flushEffects();
  await setup.settle();
  const requests = setup.requests.length;
  await old.loadThemeFromProfile();
  await old.setTheme('LIGHT', true);
  assert.equal(setup.requests.length, requests);
  assert.equal(setup.value().theme, 'DARK');
});
