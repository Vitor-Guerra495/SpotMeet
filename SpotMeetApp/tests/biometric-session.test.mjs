import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, apiUrl, configKey, createBiometricHarness, deferred, sessionKey, storedMaps } from './helpers/biometric-harness.mjs';
import { createBiometricUi } from './helpers/biometric-ui-harness.mjs';

const ready = async options => { const setup = createBiometricHarness(options); await setup.flush(); return setup; };
const enable = async options => {
  const setup = await ready(options); setup.login(); await setup.flush();
  await setup.value().enable(); await setup.flush(); return setup;
};

test('a fresh login offers biometrics; declining keeps the session without storing credentials', async () => {
  const setup = await ready();
  assert.equal(setup.value().ready, true);
  assert.equal(setup.value().offered, false);
  setup.login(); await setup.flush();
  assert.equal(setup.value().offered, true);
  setup.value().dismissOffer();
  assert.equal(setup.value().offered, false);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, account.token);
  assert.equal(setup.prompts.length, 0);
  assert.equal(setup.secureStore.size, 0);
});

test('enabling requires biometrics, then the backend, then secure persistence', async () => {
  const setup = await enable();
  assert.equal(setup.value().enabled, true);
  assert.equal(setup.value().offered, false);
  assert.equal(setup.prompts[0].disableDeviceFallback, true);
  assert.equal(setup.prompts[0].biometricsSecurityLevel, 'strong');
  assert.equal(setup.requests.length, 1);
  assert.equal(setup.requests[0].url, `${apiUrl}/users/me`);
  assert.equal(setup.requests[0].headers.Authorization, `Bearer ${account.token}`);
  const secret = JSON.parse(setup.secureStore.get(sessionKey));
  assert.deepEqual(secret, { schema: 1, token: account.token, userId: 1, apiBaseUrl: apiUrl });
  assert.ok(!setup.asyncStore.get(configKey).includes(account.token));
  assert.ok(!JSON.stringify([...setup.secureStore.values()]).includes(account.email));
  assert.equal(setup.storageCalls.find(call => call.store === 'secure' && call.action === 'set').settings.keychainAccessible, 6);
});

for (const issue of [{ authenticate: () => ({ success: false }) }, { hardware: false }, { enrolled: false },
  { level: 2 }, { secureAvailable: false }, { authenticate: () => { throw new Error('Native failure'); } }]) {
  test(`failed or unavailable setup retains login and leaves protection disabled: ${JSON.stringify(issue)}`, async () => {
    const setup = await enable(issue);
    assert.equal(setup.value().enabled, false);
    assert.equal(setup.auth.value().token, account.token);
    assert.ok(setup.value().error);
    assert.equal(setup.secureStore.size, 0);
    assert.equal(setup.asyncStore.size, 0);
  });
}

test('a cancelled enablement can be dismissed and retried from settings', async () => {
  const setup = await enable({ authenticate: (_, count) => ({ success: count > 1 }) });
  setup.value().dismissOffer();
  assert.equal(setup.value().offered, false);
  await setup.value().enable();
  assert.equal(setup.value().enabled, true);
});

test('repeated taps launch only one native authentication and one persistence flow', async () => {
  const prompt = deferred();
  const setup = await ready({ authenticate: () => prompt.promise }); setup.login(); await setup.flush();
  const first = setup.value().enable();
  await setup.flush();
  await setup.value().enable();
  setup.value().dismissOffer();
  assert.equal(setup.value().busy, true);
  assert.equal(setup.value().offered, true);
  assert.equal(setup.prompts.length, 1);
  prompt.resolve({ success: true }); await first;
  assert.equal(setup.requests.length, 1);
});

test('immediate background locking and cancelled unlocking never release content', async () => {
  const setup = await enable({ authenticate: (_, count) => ({ success: count === 1 }) });
  setup.appState('background');
  assert.equal(setup.value().covered, true);
  assert.equal(setup.value().locked, true);
  setup.appState('active');
  await setup.value().unlock();
  assert.equal(setup.value().locked, true);
  assert.equal(setup.value().enabled, true);
  assert.equal(setup.prompts[1].disableDeviceFallback, false);
  assert.equal(setup.prompts[1].fallbackLabel, 'Usar código do aparelho');
});

for (const delay of [0, 60000, 300000, 3600000, 10800000, 86400000]) {
  test(`background timeout ${delay} is selectable, persisted and exact at the boundary`, async () => {
    const setup = await enable();
    await setup.value().setDelay(delay);
    assert.equal(setup.value().delay, delay);
    assert.equal(JSON.parse(setup.asyncStore.get(configKey)).delay, delay);
    if (delay > 0) {
      setup.appState('background'); setup.advance(delay - 1); setup.appState('active');
      assert.equal(setup.value().locked, false);
    }
    setup.appState('background'); setup.advance(delay); setup.appState('active');
    assert.equal(setup.value().locked, true);
    await setup.value().unlock();
    assert.equal(setup.value().locked, false);
    assert.equal(setup.auth.value().name, 'Server User');
  });
}

test('clock rollback and invalid timeout values cannot defer locking', async () => {
  const setup = await enable();
  assert.equal(setup.utility.needsBiometricLock(60000, 1000, 500), true);
  assert.equal(setup.utility.needsBiometricLock(1234, 1000, 1001), true);
  await setup.value().setDelay(1234);
  assert.equal(setup.value().delay, 0);
});

test('reopening always starts locked without restoring a token or reading it before device authentication', async () => {
  const setup = await ready(storedMaps(86400000));
  assert.equal(setup.value().locked, true);
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.storageCalls.some(call => call.store === 'secure' && call.action === 'get'), false);
  await setup.value().unlock();
  assert.equal(setup.value().locked, false);
  assert.equal(setup.auth.value().token, account.token);
  assert.equal(setup.auth.value().email, 'current@example.com');
  assert.equal(setup.value().offered, false);
  assert.equal(setup.prompts[0].disableDeviceFallback, false);
  assert.equal(setup.requests.length, 1);
});

test('backend roles, not cached roles, select the restored session', async () => {
  const setup = await ready({ ...storedMaps(), respond: () => ({ body: { id: 1, role: 'ADMIN', name: 'Admin', email: 'admin@example.com' } }) });
  await setup.value().unlock();
  assert.equal(setup.auth.value().role, 'ADMIN');
});

for (const status of [401, 403, 404]) {
  test(`restoration HTTP ${status} clears stored protection and requires login`, async () => {
    const setup = await ready({ ...storedMaps(), respond: () => ({ status }) });
    await setup.value().unlock(); await setup.flush();
    assert.equal(setup.auth.value().token, null);
    assert.equal(setup.value().locked, false);
    assert.equal(setup.value().enabled, false);
    assert.equal(setup.secureStore.size, 0);
    assert.equal(setup.asyncStore.size, 0);
  });
}

for (const issue of [() => ({ status: 503 }), () => { throw new TypeError('Network unavailable'); }]) {
  test('backend unavailability keeps a saved session locked for retry', async () => {
    const setup = await ready({ ...storedMaps(), respond: issue });
    await setup.value().unlock();
    assert.equal(setup.auth.value().token, null);
    assert.equal(setup.value().locked, true);
    assert.ok(setup.value().error);
    assert.equal(setup.secureStore.size, 1);
  });
}

for (const body of [{ id: 2, role: 'USER', name: 'Other', email: 'other@example.com' },
  { id: 1, role: 'ORG_OWNER', name: 'Wrong', email: 'wrong@example.com' }, { id: 1 }]) {
  test('malformed or mismatched backend identity cannot restore a session', async () => {
    const setup = await ready({ ...storedMaps(), respond: () => ({ body }) });
    await setup.value().unlock();
    assert.equal(setup.auth.value().token, null);
    assert.equal(setup.value().enabled, false);
    assert.equal(setup.secureStore.size, 0);
  });
}

test('stored tokens are not sent to a different API server', async () => {
  const setup = await ready({ ...storedMaps(), apiUrl: 'https://different.example.com/api' });
  assert.equal(setup.value().locked, false);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.requests.length, 0);
});

test('an orphaned iOS keychain session without local opt-in is removed instead of restored', async () => {
  const maps = storedMaps(); maps.asyncStore.clear();
  const setup = await ready({ ...maps, platform: 'ios' });
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.secureStore.size, 0);
});

test('missing or invalid stored credentials return to login after device confirmation', async () => {
  const maps = storedMaps(); maps.secureStore.set(sessionKey, '{"token":"invalid"}');
  const setup = await ready(maps);
  await setup.value().unlock();
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.requests.length, 0);
});

test('fallback to email and password clears the saved session before a new login', async () => {
  const setup = await ready(storedMaps());
  await setup.value().returnToLogin();
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.asyncStore.size, 0);
  setup.login({ ...account, userId: 2, token: 'other-account' }); await setup.flush();
  assert.equal(setup.value().offered, true);
  assert.equal(setup.value().enabled, false);
});

test('disabling removes persistence while retaining the currently authenticated session', async () => {
  const setup = await enable();
  await setup.value().disable();
  assert.equal(setup.auth.value().token, account.token);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.asyncStore.size, 0);
  setup.appState('background'); setup.appState('active');
  assert.equal(setup.value().locked, false);
});

test('central logout clears secure session and optional configuration synchronously in memory, asynchronously on disk', async () => {
  const setup = await enable();
  const removal = setup.auth.value().signOut();
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.value().enabled, false);
  await removal;
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.asyncStore.size, 0);
});

for (const ending of ['logout', 'new-account', 'background', 'unmount', 'new-server']) {
  test(`a delayed setup prompt after ${ending} cannot enable or restore the previous session`, async () => {
    const prompt = deferred();
    const setup = await ready({ authenticate: () => prompt.promise }); setup.login(); await setup.flush();
    const pending = setup.value().enable(); await setup.flush();
    if (ending === 'logout') void setup.auth.value().signOut();
    if (ending === 'new-account') setup.login({ ...account, token: 'new-account', userId: 2 });
    if (ending === 'background') setup.appState('background');
    if (ending === 'unmount') setup.unmount();
    if (ending === 'new-server') setup.api.API_BASE_URL = 'https://new.example.com/api';
    prompt.resolve({ success: true }); await pending;
    assert.equal(setup.secureStore.size, 0);
    assert.equal(setup.asyncStore.size, 0);
    assert.equal(setup.requests.length, 0);
    if (ending === 'new-account') assert.equal(setup.auth.value().token, 'new-account');
  });
}

for (const ending of ['logout', 'new-account', 'background', 'new-server']) {
  test(`a delayed backend confirmation after ${ending} cannot restore a stored account`, async () => {
    const reply = deferred();
    const setup = await ready({ ...storedMaps(), respond: () => reply.promise });
    const pending = setup.value().unlock(); await setup.flush();
    if (ending === 'logout') void setup.auth.value().signOut();
    if (ending === 'new-account') setup.login({ ...account, token: 'new-account', userId: 2 });
    if (ending === 'background') setup.appState('background');
    if (ending === 'new-server') setup.api.API_BASE_URL = 'https://new.example.com/api';
    reply.resolve({ body: { id: 1, role: 'ADMIN', name: 'Old', email: 'old@example.com' } }); await pending;
    assert.equal(setup.auth.value().token, ending === 'new-account' ? 'new-account' : null);
    if (ending === 'background' || ending === 'new-server') assert.equal(setup.value().locked, true);
  });
}

test('JWT replacement after email verification keeps protection and saves only the new token', async () => {
  const setup = await enable();
  setup.auth.value().updateSession({ token: 'replacement-email-token', email: 'new@example.com' });
  await setup.flush();
  assert.equal(setup.value().enabled, true);
  assert.equal(JSON.parse(setup.secureStore.get(sessionKey)).token, 'replacement-email-token');
  assert.equal(setup.prompts.length, 1);
  setup.auth.value().updateSession({ name: 'New name' });
  await setup.flush();
  assert.equal(setup.value().enabled, true);
});

test('an old popup callback cannot enable or log out a new login', async () => {
  const setup = await ready(); setup.login(); await setup.flush();
  const old = setup.value();
  setup.login({ ...account, token: 'new-token', userId: 2 }); await setup.flush();
  await old.enable(); await old.returnToLogin(); old.dismissOffer();
  assert.equal(setup.auth.value().token, 'new-token');
  assert.equal(setup.value().offered, true);
  assert.equal(setup.prompts.length, 0);
});

test('Face ID setup in iOS Expo Go is unavailable and keeps ordinary login working', async () => {
  const setup = await enable({ platform: 'ios', environment: 'storeClient', types: [2] });
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, account.token);
  assert.match(setup.value().error, /Face ID.*build/);
  assert.equal(setup.prompts.length, 0);
});

test('Touch ID can enable with compatible iOS local authentication and secure storage', async () => {
  const setup = await enable({ platform: 'ios', environment: 'storeClient', types: [1] });
  assert.equal(setup.value().enabled, true);
});

test('web has no native biometric offer and cannot enable protection', async () => {
  const setup = await enable({ platform: 'web' });
  assert.equal(setup.value().offered, false);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.prompts.length, 0);
});

test('system prompt inactive transitions do not immediately relock a successful setup', async () => {
  let setup;
  setup = await ready({ authenticate: () => { setup.appState('inactive'); setup.appState('active'); return { success: true }; } });
  setup.login(); await setup.flush(); await setup.value().enable();
  assert.equal(setup.value().enabled, true);
  assert.equal(setup.value().locked, false);
});

test('unmount removes the app-state subscription', async () => {
  const setup = await ready(); assert.equal(setup.listenerCount(), 1);
  setup.unmount(); assert.equal(setup.listenerCount(), 0);
});

test('the real popup offers Sim and Não only after a successful login', async () => {
  const setup = await ready();
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  assert.equal(gate.modals().length, 0);
  setup.login(); await setup.flush();
  assert.match(gate.text(), /Deseja habilitar a biometria/);
  await gate.press('Não');
  assert.equal(gate.modals().length, 0);
  assert.match(gate.text(), /Sensitive protected content/);
  assert.equal(setup.auth.value().token, account.token);
});

test('the real popup Sim runs native setup and closes only after successful enablement', async () => {
  const setup = await ready(); setup.login(); await setup.flush();
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  await gate.press('Sim');
  assert.equal(setup.value().enabled, true);
  assert.equal(gate.modals().length, 0);
});

test('the real gate unmounts protected content while locked and signs out only after the warning', async () => {
  const setup = await ready({ ...storedMaps(), authenticate: () => { setup.advance(2000); return { success: false }; } });
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  assert.ok(!gate.text().includes('Sensitive protected content'));
  await setup.flush();
  assert.match(gate.text(), /continua bloqueado/);
  await gate.press('Usar a senha do aparelho');
  assert.match(setup.prompts.at(-1).promptDescription, /senha do aparelho/);
  assert.equal(setup.prompts.at(-1).disableDeviceFallback, false);
  await gate.press('Sair desta conta');
  assert.equal(gate.confirmations.length, 1);
  assert.match(gate.confirmations[0].message, /biometria deste aparelho será desligada/);
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.secureStore.size, 0);
});

test('an automatic prompt that Android cancels at once is asked again, without an error', async () => {
  const setup = await ready({ ...storedMaps(), authenticate: (_settings, count) => ({ success: count > 1 }) });
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  gate.render(); await setup.flush();
  assert.equal(setup.prompts.length, 1);
  assert.ok(!gate.text().includes('continua bloqueado'));
  await new Promise(resolve => setTimeout(resolve, 800));
  await setup.flush();
  assert.equal(setup.prompts.length, 2);
  assert.equal(setup.value().locked, false);
});

test('a cancel that took the person some time keeps the message and is not asked again', async () => {
  const setup = await ready({ ...storedMaps(), authenticate: () => { setup.advance(2000); return { success: false }; } });
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  gate.render(); await setup.flush();
  assert.match(gate.text(), /continua bloqueado/);
  await new Promise(resolve => setTimeout(resolve, 800));
  await setup.flush();
  assert.equal(setup.prompts.length, 1);
});

test('cancelling a native unlock does not create an automatic prompt loop after inactive and active', async () => {
  const setup = await ready({ ...storedMaps(), authenticate: () => ({ success: false }) });
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  gate.render(); await setup.flush();
  assert.equal(setup.prompts.length, 1);
  setup.appState('inactive'); gate.render();
  setup.appState('active'); gate.render(); await setup.flush();
  assert.equal(setup.prompts.length, 1);
  assert.ok(!gate.text().includes('Sensitive protected content'));
  await gate.press('Desbloquear');
  assert.equal(setup.prompts.length, 2);
});

test('the background privacy modal is opaque even during the selected waiting period', async () => {
  const setup = await enable(); await setup.value().setDelay(300000);
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  setup.appState('background');
  assert.equal(setup.value().locked, false);
  assert.equal(gate.modals().length, 1);
  assert.ok(!gate.modals()[0].transparent);
});

test('the real settings switch enables, shows all six periods, then disables securely', async () => {
  const setup = await ready(); setup.login(); await setup.flush(); setup.value().dismissOffer();
  const settings = createBiometricUi('../src/components/auth/BiometricSettings.tsx', setup);
  assert.equal(settings.button('Bloqueio biométrico').accessibilityState.checked, false);
  await settings.press('Bloqueio biométrico');
  assert.equal(settings.button('Bloqueio biométrico').accessibilityState.checked, true);
  for (const delay of setup.utility.BIOMETRIC_DELAYS) {
    await settings.press(delay.label);
    assert.equal(settings.button(delay.label).accessibilityState.checked, true);
    assert.equal(setup.value().delay, delay.value);
  }
  await settings.press('Bloqueio biométrico');
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.secureStore.size, 0);
});

test('settings controls cannot mutate after blur, unmount or a newer account', async () => {
  const setup = await enable();
  const settings = createBiometricUi('../src/components/auth/BiometricSettings.tsx', setup);
  const old = settings.button('Bloqueio biométrico');
  settings.setFocus(false); await old.onPress();
  assert.equal(setup.value().enabled, true);
  settings.setFocus(true); const timeout = settings.button('24 horas'); settings.unmount();
  await timeout.onPress();
  assert.equal(setup.value().delay, 0);
});

test('a secure write failure does not claim protection was enabled or leave opt-in behind', async () => {
  const setup = await enable({ store(call) { if (call.store === 'secure' && call.action === 'set') throw new Error('Storage failed'); } });
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, account.token);
  assert.equal(setup.asyncStore.size, 0);
  assert.ok(setup.value().error);
});

test('a failure saving opt-in cleans the staged token and keeps ordinary login', async () => {
  const setup = await enable({ store(call) { if (call.store === 'async' && call.action === 'set') throw new Error('Storage failed'); } });
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.auth.value().token, account.token);
});

test('a delayed native secure write is serialized with logout and cannot survive its cleanup', async () => {
  const writing = deferred();
  const setup = await ready({ store(call) { if (call.store === 'secure' && call.action === 'set') return writing.promise; } });
  setup.login(); await setup.flush();
  const pending = setup.value().enable(); await setup.flush();
  assert.ok(setup.storageCalls.some(call => call.store === 'secure' && call.action === 'set'));
  const logout = setup.auth.value().signOut();
  writing.resolve(); await Promise.all([pending, logout]);
  assert.equal(setup.auth.value().token, null);
  assert.equal(setup.asyncStore.size, 0);
  assert.equal(setup.secureStore.size, 0);
});

test('a delayed opt-in write after logout cannot retain a usable saved session', async () => {
  const writing = deferred();
  const setup = await ready({ store(call) { if (call.store === 'async' && call.action === 'set') return writing.promise; } });
  setup.login(); await setup.flush();
  const pending = setup.value().enable(); await setup.flush();
  const logout = setup.auth.value().signOut(); writing.resolve(); await Promise.all([pending, logout]);
  assert.equal(setup.secureStore.size, 0);
  assert.equal(setup.asyncStore.size, 0);
});

test('failed disablement keeps local protection enabled and reports the removal failure', async () => {
  let fail = false;
  const setup = await enable({ store(call) { if (fail && call.action === 'remove') throw new Error('Storage failure'); } });
  fail = true; await setup.value().disable();
  assert.equal(setup.value().enabled, true);
  assert.equal(setup.auth.value().token, account.token);
  assert.match(setup.value().error, /remover/);
});

test('backend failure during setup does not enable protection or undo login', async () => {
  const setup = await enable({ respond: () => ({ status: 500 }) });
  assert.equal(setup.value().enabled, false);
  assert.equal(setup.auth.value().token, account.token);
  assert.equal(setup.secureStore.size, 0);
});

test('existing authenticated context during provider startup does not leave the app loading', async () => {
  const setup = await ready({ session: account });
  assert.equal(setup.value().ready, true);
  assert.equal(setup.auth.value().token, account.token);
});

test('a delayed revocation cleanup cannot show an ended-session notice over a newer login', async () => {
  const removing = deferred();
  const setup = await ready({ ...storedMaps(), respond: () => ({ status: 401 }),
    store(call) { if (call.action === 'remove') return removing.promise; },
  });
  const pending = setup.value().unlock(); await setup.flush();
  assert.equal(setup.auth.value().token, null);
  setup.login({ ...account, token: 'new-valid-session', userId: 2 });
  removing.resolve(); await pending; await setup.flush();
  assert.equal(setup.auth.value().token, 'new-valid-session');
  assert.equal(setup.alerts.length, 0);
});

test('the cover shown while the app is away repeats the opening screen, not the lock screen', async () => {
  const setup = await enable();
  await setup.value().setDelay(60000);
  setup.appState('background');
  assert.equal(setup.value().covered, true);
  assert.equal(setup.value().locked, false);
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup);
  const covers = gate.modals();
  assert.equal(covers.length, 1);
  const cover = JSON.stringify(covers[0].children);
  assert.match(cover, /splash-icon\.png/);
  assert.doesNotMatch(cover, /lock-closed|bloqueado/);
  setup.appState('active');
  assert.equal(setup.value().covered, false);
  assert.equal(setup.value().locked, false, 'back before the chosen time, nothing asks for the fingerprint');
  assert.equal(gate.modals().length, 0);
  assert.match(gate.text(), /Sensitive protected content/);
});
