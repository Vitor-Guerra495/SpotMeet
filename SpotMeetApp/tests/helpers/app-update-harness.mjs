import assert from 'node:assert/strict';
import { loadModule } from './screen-harness.mjs';

export function releaseResponse(body, status = 200, contentType = 'application/json', length = null) {
  return { status, headers: { get(name) { return name === 'content-type' ? contentType : length; } },
    text: async () => typeof body === 'string' ? body : JSON.stringify(body) };
}

// Executes the actual update hook and notice with simulated native APIs and network.
export function createAppUpdateHarness(options = {}) {
  const slots = [], effects = [], timers = new Map(), listeners = new Set(), requests = [], links = [];
  let cursor = 0, pending = [], dirty = false, mounted = true, nextTimer = 0, now = 0, afterUnmount = 0, value;
  const api = { API_BASE_URL: 'https://api.example.test/api' };
  const biometric = { ready: true, locked: false, covered: false, offered: false, busy: false };
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => {
        if (!mounted) afterUnmount++;
        const resolved = typeof next === 'function' ? next(slots[i]) : next;
        if (!Object.is(slots[i], resolved)) dirty = true;
        slots[i] = resolved;
      }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useEffect(callback, deps) {
      const i = cursor++, old = effects[i];
      if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) pending.push(() => {
        old?.cleanup?.(); effects[i] = { deps, cleanup: callback() };
      });
    },
  };
  const native = Object.fromEntries(['Modal', 'View', 'ScrollView', 'Text', 'TouchableOpacity'].map(n => [n, n]));
  native.StyleSheet = { create: styles => styles };
  native.Platform = { OS: options.platform ?? 'android' };
  native.AppState = { currentState: options.initialVisibility ?? 'active', addEventListener(type, callback) {
    assert.equal(type, 'change'); listeners.add(callback); return { remove: () => listeners.delete(callback) };
  } };
  native.Linking = { openURL(url) { links.push(url); return options.openURL?.(url) ?? Promise.resolve(); } };
  const globals = { __DEV__: options.development ?? false, AbortController,
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(url, config) { requests.push({ url, config }); return options.fetch?.(url, config) ?? releaseResponse(null, 204); },
  };
  const utility = loadModule('../src/utils/appUpdate.ts');
  const { useAppUpdate } = loadModule('../src/hooks/useAppUpdate.ts', {
    react, 'react-native': native, '../config/api': api, '../utils/appUpdate': utility,
    'expo-constants': { __esModule: true, default: { executionEnvironment: options.environment ?? 'standalone' } },
    'expo-application': { applicationId: 'com.anonymous.SpotMeetApp', nativeApplicationVersion: '1.0.0', nativeBuildVersion: '1', ...options.application },
  }, globals);
  const notice = loadModule('../src/components/ui/AppUpdateNotice.tsx', {
    react, 'react-native': native, '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    '../../context/ThemeContext': { useTheme: () => ({ colors: { card: '#222', text: '#fff' } }) },
    '../../context/BiometricContext': { useBiometric: () => biometric },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 16 }) },
    '../../hooks/useAppUpdate': { useAppUpdate(paused) { value = useAppUpdate(paused); return value; } },
    '../forms/FormButton': { __esModule: true, default: ({ label, onPress, loading }) => react.createElement('TouchableOpacity',
      { accessibilityLabel: label, disabled: loading, onPress }, react.createElement('Text', null, label)) },
  }).default;
  let tree;
  function render() {
    if (!mounted) return tree;
    for (let attempt = 0; attempt < 20; attempt++) {
      dirty = false; cursor = 0; tree = notice();
      const queue = pending; pending = []; queue.forEach(fn => fn());
      if (!dirty) return tree;
    }
    assert.fail('Update notice did not settle');
  }
  async function flush() { for (let i = 0; i < 40; i++) { await Promise.resolve(); if (dirty) render(); } render(); }
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object' || (node.type === 'Modal' && !node.props.visible)) return [];
    if (typeof node.type === 'function') return nodes(node.type(node.props));
    return [node, ...nodes(node.props.children)];
  }
  function text(node) {
    if (Array.isArray(node)) return node.map(text).join('');
    if (!node || typeof node !== 'object') return node ?? '';
    if (node.type === 'Modal' && !node.props.visible) return '';
    if (typeof node.type === 'function') return text(node.type(node.props));
    return text(node.props.children);
  }
  render();
  return { requests, links, api, render, flush,
    get value() { render(); return value; },
    text() { return text(render()); },
    button(label) { const node = nodes(render()).find(n => n.type === 'TouchableOpacity' && n.props.accessibilityLabel === label);
      assert.ok(node, `Missing update action: ${label}`); return node.props; },
    modals() { return nodes(render()).filter(n => n.type === 'Modal').map(n => n.props); },
    async press(label) { await this.button(label).onPress(); await flush(); },
    setBiometric(next) { Object.assign(biometric, next); render(); },
    setApi(next) { api.API_BASE_URL = next; render(); },
    setVisibility(next) { native.AppState.currentState = next; listeners.forEach(fn => fn(next)); render(); },
    async advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
      await flush();
    },
    timerCount: () => timers.size, listenerCount: () => listeners.size, writesAfterUnmount: () => afterUnmount,
    unmount() { mounted = false; effects.forEach(effect => effect?.cleanup?.()); },
  };
}
