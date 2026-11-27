import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommonActions, StackRouter, TabRouter } from '@react-navigation/routers';
import { loadModule } from './helpers/screen-harness.mjs';
import { account, createBiometricHarness, deferred, storedMaps } from './helpers/biometric-harness.mjs';
import { createBiometricUi } from './helpers/biometric-ui-harness.mjs';

const admin = { ...account, role: 'SYSADMIN' };

// Runs the real session wrapper and biometric gate with the installed navigation routers.
function navigationUi(setup) {
  const slots = [];
  let cursor = 0, state, container, holderKey;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
  };
  const SessionNavigation = loadModule('../src/components/auth/SessionNavigation.tsx', {
    react, '@react-navigation/native': { NavigationContainer: 'NavigationContainer' },
    '../../context/AuthContext': { useAuth: setup.auth.value }, '../../config/api': setup.api,
    './BiometricGate': { default: 'BiometricGate', __esModule: true },
  }).default;
  const children = {};
  const gate = createBiometricUi('../src/components/auth/BiometricGate.tsx', setup, children);
  const stack = StackRouter({ initialRouteName: 'Main' });
  const stackOptions = { routeNames: ['Auth', 'Main'], routeParamList: {}, routeGetIdList: {} };
  const tabOptions = () => ({
    routeNames: ['ADMIN', 'SYSADMIN'].includes(setup.auth.value().role)
      ? ['AdminApprovals', 'AdminOrganizations', 'AdminReports', 'AdminControls'] : ['Organization', 'Settings'],
    routeParamList: {}, routeGetIdList: {},
  });
  const tabs = TabRouter({});
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object') return [];
    if (node.type === 'Modal' && !node.props.visible) return [];
    return [node, ...nodes(node.props.children)];
  }
  function render() {
    cursor = 0;
    const wrapper = SessionNavigation({ navigationRef: {}, children: 'Sensitive protected content' });
    children.children = wrapper.props.children;
    const tree = nodes(gate.render());
    container = tree.find(node => node.type === 'NavigationContainer')?.props;
    if (!container) { state = undefined; return; }
    // A new key on the view that holds the screens remounts them, as React does.
    const holder = tree.find(node => node.props.key !== undefined && nodes(node.props.children).some(child => child.type === 'NavigationContainer'));
    if (holder?.props.key !== holderKey) { holderKey = holder?.props.key; state = undefined; }
    if (!state) {
      const initial = container.initialState ?? { stale: true,
        routes: [{ name: setup.auth.value().token ? 'Main' : 'Auth' }] };
      state = stack.getRehydratedState(initial, stackOptions);
      state = { ...state, routes: state.routes.map(route => route.name === 'Main'
        ? { ...route, state: tabs.getRehydratedState(route.state ?? { stale: true, routes: [] }, tabOptions()) } : route) };
    }
    return state;
  }
  function select(name) {
    render();
    const main = state.routes.find(route => route.name === 'Main');
    const next = tabs.getStateForAction(main.state, CommonActions.navigate(name), tabOptions());
    assert.ok(next);
    state = { ...state, routes: [{ ...main, state: next }] };
    container.onStateChange(state);
    render();
  }
  return {
    render, select, gate,
    state: () => render(),
    selected: () => { const main = render()?.routes.find(route => route.name === 'Main');
      return main?.state.routes[main.state.index].name; },
    callback: () => { render(); return container.onStateChange; },
    remount: () => { state = undefined; return render(); },
    screensKey: () => { render(); return holderKey; },
  };
}

async function enabled(session = admin, options = {}) {
  const setup = createBiometricHarness(options); await setup.flush();
  setup.login(session); await setup.flush(); await setup.value().enable(); await setup.flush();
  return setup;
}

for (const tab of ['AdminOrganizations', 'AdminReports', 'AdminControls']) {
  test(`unlock restores ${tab} in the same session and keeps Auth out of the stack`, async () => {
    const setup = await enabled(admin, { respond: () => ({ body: { id: 1, role: 'SYSADMIN', name: 'Admin', email: 'admin@example.com' } }) });
    const ui = navigationUi(setup); ui.select(tab);
    setup.appState('background'); ui.render();
    assert.equal(setup.value().locked, true);
    assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
    setup.appState('active'); ui.render(); await setup.flush();
    assert.equal(setup.value().locked, false);
    assert.equal(ui.selected(), tab);
    assert.deepEqual(Array.from(ui.state().routes, route => route.name), ['Main']);
    assert.equal(stackBack(ui.state()), null);
    ui.gate.unmount(); setup.unmount();
  });
}

function stackBack(state) {
  return StackRouter({}).getStateForAction(state, CommonActions.goBack(), {
    routeNames: ['Auth', 'Main'], routeParamList: {}, routeGetIdList: {},
  });
}

test('the user Settings tab survives repeated locks and a profile update in the same session', async () => {
  const setup = await enabled(account);
  const ui = navigationUi(setup); ui.select('Settings');
  setup.auth.value().updateSession({ name: 'Updated name' }); await setup.flush();
  for (let i = 0; i < 2; i++) {
    setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
    assert.equal(ui.selected(), 'Settings');
  }
  ui.gate.unmount(); setup.unmount();
});

test('the screens stay mounted under the lock, so the person returns to where they were', async () => {
  const setup = await enabled(account);
  const ui = navigationUi(setup); ui.select('Settings');
  const key = ui.screensKey();
  setup.appState('background'); ui.render();
  assert.equal(setup.value().locked, true);
  assert.equal(ui.screensKey(), key);
  assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
  assert.match(ui.gate.text(), /SpotMeet bloqueado/);
  setup.appState('active'); ui.render(); await setup.flush();
  assert.equal(setup.value().locked, false);
  assert.equal(ui.screensKey(), key);
  assert.equal(ui.selected(), 'Settings');
  ui.gate.unmount(); setup.unmount();
});

test('cancelled unlocking stays locked and explicit retry restores the previous tab', async () => {
  const setup = await enabled(account, { authenticate: (_, count) => ({ success: count !== 2 }) });
  const ui = navigationUi(setup); ui.select('Settings');
  setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
  assert.equal(setup.value().locked, true);
  assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
  await ui.gate.press('Desbloquear');
  assert.equal(ui.selected(), 'Settings');
  ui.gate.unmount(); setup.unmount();
});

test('restoration waits for the backend and a connection failure never reveals saved navigation', async () => {
  const reply = deferred(); let fail = false;
  const setup = await enabled(account, { respond: (_, count) => count === 1 ? {} : fail ? Promise.reject(new Error('Offline')) : reply.promise });
  const ui = navigationUi(setup); ui.select('Settings');
  setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
  assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
  assert.equal(setup.value().locked, true);
  reply.reject(new Error('Offline')); await setup.flush();
  assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
  assert.equal(setup.value().locked, true);
  fail = true; await ui.gate.press('Desbloquear');
  assert.doesNotMatch(ui.gate.text(), /Sensitive protected content/);
  ui.gate.unmount(); setup.unmount();
});

test('revoked sessions discard the saved screen and open Auth', async () => {
  const setup = await enabled(account, { respond: (_, count) => count === 1 ? {} : { status: 401 } });
  const ui = navigationUi(setup); ui.select('Settings');
  setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
  assert.equal(setup.auth.value().token, null);
  assert.equal(ui.state().routes[0].name, 'Auth');
  assert.equal(ui.selected(), undefined);
  ui.gate.unmount(); setup.unmount();
});

test('a role changed by the backend discards the administrator screen on unlock', async () => {
  const setup = await enabled(admin, { respond: (_, count) => ({ body: {
    id: 1, role: count === 1 ? 'SYSADMIN' : 'USER', name: 'Current User', email: 'current@example.com',
  } }) });
  const ui = navigationUi(setup); ui.select('AdminReports');
  setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
  assert.equal(setup.auth.value().role, 'USER');
  assert.equal(ui.selected(), 'Organization');
  ui.gate.unmount(); setup.unmount();
});

for (const replacement of ['logout', 'account', 'token', 'role', 'server']) {
  test(`${replacement} changes discard navigation and ignore an old state callback`, async () => {
    const setup = await enabled(account);
    const ui = navigationUi(setup); ui.select('Settings');
    const oldCallback = ui.callback(), oldState = ui.state();
    if (replacement === 'logout') { await setup.auth.value().signOut(); setup.login(account); }
    if (replacement === 'account') setup.login({ ...account, token: 'new-session', userId: 2 });
    if (replacement === 'token') setup.auth.value().updateSession({ token: 'new-token' });
    if (replacement === 'role') setup.auth.value().updateSession({ role: 'ADMIN' });
    if (replacement === 'server') setup.api.API_BASE_URL = 'https://other.example.com/api';
    await setup.flush(); oldCallback(oldState); ui.render(); oldCallback(oldState); ui.remount();
    assert.equal(ui.selected(), replacement === 'role' ? 'AdminApprovals' : 'Organization');
    ui.gate.unmount(); setup.unmount();
  });
}

test('an undefined unmount notification does not erase the last selected tab', async () => {
  const setup = await enabled(account);
  const ui = navigationUi(setup); ui.select('Settings'); ui.callback()(undefined);
  setup.appState('background'); ui.render(); setup.appState('active'); ui.render(); await setup.flush();
  assert.equal(ui.selected(), 'Settings');
  ui.gate.unmount(); setup.unmount();
});

test('a new process has no navigation snapshot even when secure login restoration succeeds', async () => {
  const setup = createBiometricHarness(storedMaps()); await setup.flush();
  const ui = navigationUi(setup); ui.render(); await setup.flush();
  assert.equal(ui.selected(), 'Organization');
  ui.gate.unmount(); setup.unmount();
});
