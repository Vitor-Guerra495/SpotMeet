import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

function harness() {
  const state = [], effects = [];
  let cursor = 0, changed = false, queued = [], active = true, visible = true;
  let session = { token: 'test-session', role: 'SYSADMIN', version: 0 };
  let actions = 0, closed = 0;
  const listeners = new Set();
  const api = { API_BASE_URL: 'https://api.example.com' };
  const service = loadModule('../src/utils/confirmation.ts');
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { const next = typeof value === 'function' ? value(state[index]) : value;
        if (!Object.is(state[index], next)) changed = true; state[index] = next; }];
    },
    useRef(initial) { const index = cursor++; return state[index] ??= { current: initial }; },
    useEffect(callback, dependencies) {
      const index = cursor++, old = effects[index];
      if (!old || dependencies.some((value, i) => !Object.is(value, old.dependencies[i]))) {
        queued.push(() => { old?.cleanup?.(); effects[index] = { dependencies, cleanup: callback() }; });
      }
    },
  };
  const native = Object.fromEntries(['ActivityIndicator', 'Modal', 'ScrollView', 'Text', 'TouchableOpacity', 'View'].map(type => [type, type]));
  native.StyleSheet = { create: value => value, absoluteFill: { position: 'absolute', top: 0, bottom: 0, right: 0, left: 0 } };
  const Component = loadModule('../src/components/ui/ConfirmationHost.tsx', {
    react, 'react-native': native, '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 30, bottom: 20 }) },
    '../../context/AuthContext': { useAuth: () => ({ ...session, getSession: () => session }) },
    '../../context/ThemeContext': { useTheme: () => ({ colors: { primary: '#5C6BC0', danger: '#FF5959', card: '#202020', text: '#FFFFFF', subtext: '#CCCCCC', border: '#444444' } }) },
    '../../config/api': api, '../../utils/confirmation': service,
    '../../utils/syncBus': { isAppVisible: () => visible,
      subscribeVisibility(listener) { listeners.add(listener); return () => listeners.delete(listener); } },
    './ToastHost': { default: 'ToastHost', __esModule: true },
  }).default;
  function render() {
    for (let i = 0; i < 10; i++) {
      cursor = 0; changed = false;
      const tree = Component({ active }); const queue = queued; queued = []; queue.forEach(effect => effect());
      if (!changed) return tree;
    }
    assert.fail('Confirmation did not settle');
  }
  function nodes(value) { if (Array.isArray(value)) return value.flatMap(nodes); return value && typeof value === 'object' ? [value, ...nodes(value.props?.children)] : []; }
  function text(value) { if (Array.isArray(value)) return value.map(text).join(''); return value && typeof value === 'object' ? text(value.props?.children) : value ?? ''; }
  render();
  return {
    service, render, api,
    show(overrides = {}) { service.requestConfirmation({ title: 'Excluir organização', message: 'Ação permanente.', confirmText: 'Excluir', destructive: true,
      onConfirm: () => { actions++; }, onClosed: () => { closed++; }, ...overrides }); return render(); },
    button(label) { const found = nodes(render()).find(node => node.type === 'TouchableOpacity' && node.props.accessibilityLabel === label); assert.ok(found, label); return found.props; },
    modal: () => render().props, text: () => text(render()),
    actions: () => actions, closed: () => closed,
    setActive(value) { active = value; render(); },
    setVisibility(value) { visible = value; [...listeners].forEach(listener => listener(value)); render(); },
    session(next) { session = { ...session, version: session.version + 1, ...next }; render(); },
    unmount() { effects.forEach(effect => effect?.cleanup?.()); },
  };
}

for (const kind of ['Cancelar', 'Cancelar confirmação', 'back', 'dismiss']) {
  test(`${kind} closes once and never performs the requested action`, () => {
    const h = harness(); h.show(); const modal = h.modal();
    if (kind === 'back') modal.onRequestClose();
    else if (kind === 'dismiss') modal.onDismiss();
    else h.button(kind).onPress();
    modal.onDismiss();
    assert.equal(h.modal().visible, false); assert.equal(h.closed(), 1); assert.equal(h.actions(), 0); h.unmount();
  });
}

test('the requested action only executes after its explicit confirmation', async () => {
  const h = harness(); h.show();
  assert.equal(h.actions(), 0); assert.equal(h.modal().animationType, 'fade');
  assert.match(h.text(), /Excluir organização/); assert.match(h.text(), /Ação permanente/);
  await h.button('Excluir').onPress();
  assert.equal(h.actions(), 1); assert.equal(h.closed(), 1); assert.equal(h.modal().visible, false); h.unmount();
});

test('rapid confirmation and back presses cannot duplicate or interrupt the pending write', async () => {
  const h = harness(); let release, actions = 0;
  h.show({ onConfirm: () => { actions++; return new Promise(resolve => { release = resolve; }); } });
  const confirm = h.button('Excluir').onPress;
  const pending = confirm(); await confirm();
  assert.equal(h.button('Excluir').disabled, true); assert.equal(h.button('Cancelar').disabled, true);
  h.modal().onRequestClose(); assert.equal(h.modal().visible, true);
  assert.equal(actions, 1); release(); await pending;
  assert.equal(h.closed(), 1); h.unmount();
});

test('callbacks from an older dialog cannot cancel or confirm its replacement', async () => {
  const h = harness(); h.show();
  const oldCancel = h.button('Cancelar').onPress, oldConfirm = h.button('Excluir').onPress, oldDismiss = h.modal().onDismiss;
  oldCancel(); h.show({ title: 'Nova confirmação' });
  oldCancel(); oldDismiss(); await oldConfirm();
  assert.equal(h.actions(), 0); assert.equal(h.modal().visible, true); assert.match(h.text(), /Nova confirmação/);
  await h.button('Excluir').onPress(); assert.equal(h.actions(), 1); assert.equal(h.closed(), 2); h.unmount();
});

for (const change of ['session', 'server', 'background', 'hidden', 'unmount']) {
  test(`${change} cancels an unanswered confirmation and invalidates its callback`, async () => {
    const h = harness(); h.show(); const old = h.button('Excluir').onPress;
    if (change === 'session') h.session({ token: 'other-session' });
    if (change === 'server') { h.api.API_BASE_URL = 'https://other.example.com'; h.render(); }
    if (change === 'background') h.setVisibility(false);
    if (change === 'hidden') h.setActive(false);
    if (change === 'unmount') h.unmount();
    await old(); assert.equal(h.actions(), 0); assert.equal(h.closed(), 1);
    if (change !== 'unmount') h.unmount();
  });
}

test('a late action completion does not close a new dialog after backgrounding', async () => {
  const h = harness(); let finish;
  h.show({ onConfirm: () => new Promise(resolve => { finish = resolve; }) });
  const pending = h.button('Excluir').onPress();
  h.setVisibility(false); h.setVisibility(true); h.show({ title: 'Confirmação atual' });
  finish(); await pending;
  assert.equal(h.modal().visible, true); assert.match(h.text(), /Confirmação atual/);
  await h.button('Excluir').onPress(); assert.equal(h.actions(), 1); h.unmount();
});

test('a thrown action shows a generic error and cannot be retried from a stale button', async () => {
  const h = harness(); let calls = 0;
  h.show({ onConfirm: () => { calls++; throw new Error('private backend detail'); } });
  const confirm = h.button('Excluir').onPress; await confirm(); await confirm();
  assert.equal(calls, 1); assert.equal(h.button('Excluir').disabled, true);
  assert.doesNotMatch(h.text(), /private backend/); assert.match(h.text(), /confira os dados/);
  h.button('Cancelar').onPress(); assert.equal(h.closed(), 1); h.unmount();
});

test('the service uses the active modal host and rejects overlapping or unavailable dialogs', () => {
  const service = loadModule('../src/utils/confirmation.ts');
  const seen = [], root = [], closed = [];
  const unregisterRoot = service.registerConfirmationHost(request => root.push(request));
  const unregisterModal = service.registerConfirmationHost(request => seen.push(request));
  const request = { title: 'A', message: 'B', confirmText: 'Confirmar', destructive: false, onConfirm() {}, onClosed: () => closed.push(true) };
  service.requestConfirmation(request); service.requestConfirmation(request);
  assert.equal(seen.length, 1); assert.equal(root.length, 0); assert.equal(closed.length, 1);
  seen[0].onClosed(); seen[0].onClosed(); unregisterModal();
  service.requestConfirmation(request); assert.equal(root.length, 1); root[0].onClosed(); unregisterRoot();
  service.requestConfirmation(request); assert.equal(closed.length, 4);
});
