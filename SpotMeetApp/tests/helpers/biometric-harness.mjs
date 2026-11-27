import assert from 'node:assert/strict';
import { loadModule } from './screen-harness.mjs';
import { createAuth } from './auth-harness.mjs';

export const account = { token: 'biometric-test-token', role: 'USER', name: 'Test User',
  email: 'user@example.com', userId: 1, emailVerified: true };
export const configKey = '@spotmeet/biometric-config';
export const sessionKey = 'spotmeet.biometric-session';
export const apiUrl = 'https://api.example.com/api';
export const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

export function createBiometricHarness(options = {}) {
  const auth = createAuth(options.session);
  const slots = [], effects = [], listeners = new Set(), requests = [], prompts = [], storageCalls = [], alerts = [];
  const asyncStore = options.asyncStore ?? new Map();
  const secureStore = options.secureStore ?? new Map();
  let cursor = 0, dirty = false, effectQueue = [], mounted = true, time = 0;
  const api = { API_BASE_URL: options.apiUrl ?? apiUrl };
  const react = {
    createContext: () => ({ Provider: 'BiometricProvider' }),
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => {
        const value = typeof next === 'function' ? next(slots[i]) : next;
        if (!Object.is(slots[i], value)) dirty = true;
        slots[i] = value;
      }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useEffect(callback, dependencies) {
      const i = cursor++, old = effects[i];
      if (!old || dependencies.some((value, j) => !Object.is(value, old.dependencies[j]))) {
        effectQueue.push(() => { old?.cleanup?.(); effects[i] = { dependencies, cleanup: callback() }; });
      }
    },
  };
  const native = {
    Platform: { OS: options.platform ?? 'android' },
    AppState: { currentState: 'active', addEventListener(event, callback) {
      assert.equal(event, 'change'); listeners.add(callback);
      return { remove: () => listeners.delete(callback) };
    } },
  };
  const store = (name, map) => ({
    async getItem(key) {
      storageCalls.push({ store: name, action: 'get', key });
      if (options.store) await options.store({ store: name, action: 'get', key });
      return map.get(key) ?? null;
    },
    async setItem(key, value, settings) {
      storageCalls.push({ store: name, action: 'set', key, value, settings });
      if (options.store) await options.store({ store: name, action: 'set', key, value, settings });
      map.set(key, value);
    },
    async removeItem(key, settings) {
      storageCalls.push({ store: name, action: 'remove', key, settings });
      if (options.store) await options.store({ store: name, action: 'remove', key, settings });
      map.delete(key);
    },
  });
  const secure = store('secure', secureStore);
  const localAuthentication = {
    SecurityLevel: { BIOMETRIC_STRONG: 3 }, AuthenticationType: { FACIAL_RECOGNITION: 2 },
    hasHardwareAsync: async () => options.hardware ?? true,
    isEnrolledAsync: async () => options.enrolled ?? true,
    getEnrolledLevelAsync: async () => options.level ?? 3,
    supportedAuthenticationTypesAsync: async () => options.types ?? [1],
    async authenticateAsync(settings) {
      prompts.push(settings);
      return await options.authenticate?.(settings, prompts.length) ?? { success: true };
    },
  };
  const utilityDependencies = {
    'react-native': native,
    'expo-constants': { default: { executionEnvironment: options.environment ?? 'standalone' }, __esModule: true },
    '@react-native-async-storage/async-storage': { default: store('async', asyncStore), __esModule: true },
    'expo-secure-store': {
      WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 6, isAvailableAsync: async () => options.secureAvailable ?? true,
      getItemAsync: secure.getItem, setItemAsync: secure.setItem, deleteItemAsync: secure.removeItem,
    },
    'expo-local-authentication': localAuthentication,
  };
  const utility = loadModule('../src/utils/biometricSession.ts', utilityDependencies, { URL });
  const { BiometricProvider } = loadModule('../src/context/BiometricContext.tsx', {
    react, 'react-native': native, './AuthContext': { useAuth: auth.value }, '../config/api': api,
    '../utils/biometricSession': utility,
    '../utils/alerts': { showAlert: (...args) => alerts.push(args) },
  }, {
    Date: { now: () => time }, AbortController, setTimeout, clearTimeout,
    async fetch(url, settings) {
      const request = { url, ...settings }; requests.push(request);
      const reply = await options.respond?.(request, requests.length) ?? {};
      return { ok: (reply.status ?? 200) >= 200 && (reply.status ?? 200) < 300,
        status: reply.status ?? 200,
        json: async () => reply.body ?? { id: auth.value().userId ?? options.storedUserId ?? 1,
          role: 'USER', name: 'Server User', email: 'current@example.com' },
      };
    },
  });
  function value() {
    cursor = 0;
    return BiometricProvider({ children: null }).props.value;
  }
  function render() {
    if (!mounted) return;
    for (let i = 0; i < 30; i++) {
      dirty = false;
      const result = value();
      const queue = effectQueue; effectQueue = [];
      queue.forEach(effect => effect());
      if (!dirty) return result;
    }
    assert.fail('Biometric provider did not settle');
  }
  const flush = async () => { for (let i = 0; i < 75; i++) { await Promise.resolve(); render(); } };
  render();
  return { auth, value: render, flush, prompts, requests, storageCalls, alerts, asyncStore, secureStore, utility, api,
    login(session = account) { auth.value().signIn(session); render(); },
    appState(next) { native.AppState.currentState = next; [...listeners].forEach(listener => listener(next)); render(); },
    advance(ms) { time += ms; },
    unmount() { mounted = false; effects.forEach(effect => effect?.cleanup?.()); },
    listenerCount: () => listeners.size,
  };
}

export function storedMaps(delay = 0, session = account, server = apiUrl) {
  return {
    asyncStore: new Map([[configKey, JSON.stringify({ schema: 1, apiBaseUrl: server, delay })]]),
    secureStore: new Map([[sessionKey, JSON.stringify({ schema: 1, apiBaseUrl: server, token: session.token, userId: session.userId })]]),
  };
}
