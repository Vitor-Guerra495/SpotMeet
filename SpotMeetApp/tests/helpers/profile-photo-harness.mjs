import assert from 'node:assert/strict';
import { createAuth } from './auth-harness.mjs';
import { loadModule } from './screen-harness.mjs';

export const photoAccount = { token: 'photo-test-session', role: 'USER', name: 'Photo User', email: 'photo@example.com', userId: 1, emailVerified: true };
export const photoData = (userId = 1) => ({ userId, imageBase64: '/9j/AA==', version: '12345678-1234-4234-8234-123456789abc' });
export const emptyPhoto = (userId = 1) => ({ userId, imageBase64: null, version: null });
export const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

export function createPhotoHarness(options = {}) {
  const auth = createAuth(options.session === undefined ? photoAccount : options.session);
  const slots = [], effects = [], listeners = new Set(), requests = [], picks = [], releases = [], alerts = [], timers = new Map();
  const bio = { ready: true, locked: false, covered: false, offered: false, allowExternalScreen: () => () => {}, ...options.biometric };
  const api = { API_BASE_URL: 'https://api.example.com/api' };
  let cursor = 0, dirty = false, queue = [], mounted = true, nextTimer = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    createContext: () => ({ Provider: 'PhotoProvider' }),
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => { const result = typeof next === 'function' ? next(slots[i]) : next; dirty ||= !Object.is(slots[i], result); slots[i] = result; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(callback, deps) {
      const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, callback }; return slots[i].callback;
    },
    useEffect(callback, deps) {
      const i = cursor++, previous = effects[i];
      if (!previous || !same(previous.deps, deps)) queue.push(() => { previous?.cleanup?.(); effects[i] = { deps, cleanup: callback() }; });
    },
  };
  const native = { AppState: { currentState: 'active', addEventListener(event, listener) {
    assert.equal(event, 'change'); listeners.add(listener); return { remove: () => listeners.delete(listener) };
  } } };
  class PhotoSelectionError extends Error {}
  class FormData { fields = []; append(name, value) { this.fields.push({ name, value }); } }
  const { ProfilePhotoProvider } = loadModule('../src/context/ProfilePhotoContext.tsx', {
    react, 'react-native': native, './AuthContext': { useAuth: auth.value }, './BiometricContext': { useBiometric: () => bio }, '../config/api': api,
    '../utils/profilePhotoData': loadModule('../src/utils/profilePhotoData.ts'),
    '../utils/profilePhotoPicker': { PhotoSelectionError, async pickProfilePhoto(source) { picks.push(source); return options.pick ? options.pick(source) : { uri: 'file:///cache/draft.jpg' }; },
      releaseDraftPhoto(draft) { if (draft) releases.push(draft.uri); } },
    '../utils/alerts': { showAlert: (...args) => alerts.push(args) },
    'expo-file-system': { File: class { constructor(uri) { this.uri = uri; } } },
    '../components/profile/UserAvatar': { forgetUserPhoto() {} },
  }, { FormData, AbortController, setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; }, clearTimeout(id) { timers.delete(id); },
    async fetch(url, settings) { const request = { url, ...settings }; requests.push(request); return options.fetch ? options.fetch(request) : reply(emptyPhoto(auth.value().userId)); },
  });
  function render() {
    if (!mounted) return last;
    for (let i = 0; i < 40; i++) {
      cursor = 0; dirty = false; last = ProfilePhotoProvider({ children: null }).props.value;
      options.onRender?.(last);
      const work = queue; queue = []; work.forEach(effect => effect());
      if (!dirty) return last;
    }
    assert.fail('Photo provider did not settle');
  }
  let last;
  const flush = async () => { for (let i = 0; i < 60; i++) { await Promise.resolve(); render(); } };
  render();
  return { auth, bio, api, requests, picks, releases, alerts, PhotoSelectionError, value: render, flush,
    biometric(values) { Object.assign(bio, values); return render(); },
    visibility(value) { native.AppState.currentState = value; [...listeners].forEach(listener => listener(value)); render(); },
    login(session = photoAccount) { auth.value().signIn(session); render(); },
    async logout() { await auth.value().signOut(); render(); await flush(); },
    timeout() { [...timers.values()].forEach(callback => callback()); },
    timerCount: () => timers.size,
    listenerCount: () => listeners.size,
    unmount() { effects.forEach(effect => effect?.cleanup?.()); mounted = false; },
  };
}
