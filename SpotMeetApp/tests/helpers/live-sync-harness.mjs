import assert from 'node:assert/strict';
import { loadModule } from './screen-harness.mjs';
import { createFormControl } from 'react-hook-form';

export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

export function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
}

// Runs the actual hooks and screens with simulated React, navigation, AppState and network.
export function createLiveHarness(options = {}) {
  const slots = [], effects = [], timers = new Map(), appListeners = new Set();
  const requests = [], alerts = [], nativeAlerts = [], confirmations = [], logs = [], navigationEvents = [], signOutCalls = [];
  let cursor = 0, dirty = false, effectQueue = [], nextTimer = 0, time = 0, mounted = true;
  let focused = true, root, value, params = options.params ?? {};
  let session = { token: 'test-session', version: 1, role: 'USER', email: 'member@example.com', userId: 1, ...options.session };
  const getSession = () => ({ token: session.token, version: session.version });
  const auth = { useAuth: () => ({ ...session, getSession, signOut() {
    signOutCalls.push(true); session = { token: null, role: null, userId: null, version: session.version + 1 }; dirty = true;
  }, updateSession() {} }) };
  const api = { API_BASE_URL: 'https://api.example.com' };
  const sameDependencies = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => {
        const result = typeof next === 'function' ? next(slots[i]) : next;
        if (!Object.is(slots[i], result)) dirty = true;
        slots[i] = result;
      }];
    },
    useRef(initial) {
      const i = cursor++;
      return slots[i] ??= { current: initial };
    },
    useMemo(factory, dependencies) {
      const i = cursor++;
      if (!slots[i] || !sameDependencies(slots[i].dependencies, dependencies)) slots[i] = { dependencies, value: factory() };
      return slots[i].value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    forwardRef(render) { return props => render(props, props.ref); },
    useEffect(callback, dependencies) {
      const i = cursor++;
      const old = effects[i];
      if (!old || !sameDependencies(old.dependencies, dependencies)) effectQueue.push(() => {
        old?.cleanup?.();
        effects[i] = { dependencies, cleanup: callback() };
      });
    },
  };
  const navigation = {
    useIsFocused: () => focused,
    useFocusEffect(callback) { react.useEffect(() => focused ? callback() : undefined, [focused, callback]); },
  };
  const native = Object.fromEntries(['View', 'Text', 'TextInput', 'TouchableOpacity', 'ActivityIndicator', 'ScrollView',
    'Image', 'Modal', 'KeyboardAvoidingView', 'RefreshControl', 'FlatList'].map(name => [name, name]));
  native.StyleSheet = { create: styles => styles };
  native.Platform = { OS: options.platform ?? 'android' };
  native.Alert = { alert: (...args) => nativeAlerts.push(args) };
  native.BackHandler = { addEventListener: () => ({ remove() {} }) };
  native.Animated = {
    Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } interpolate() { return this; } },
    event: () => () => {}, View: 'View', Image: 'Image', timing: () => ({ start: done => done?.() }),
  };
  native.AppState = {
    currentState: 'active',
    addEventListener(type, listener) {
      assert.equal(type, 'change'); appListeners.add(listener);
      return { remove: () => appListeners.delete(listener) };
    },
  };
  const addTimer = (callback, ms, repeat) => {
    const id = ++nextTimer;
    timers.set(id, { callback, ms, repeat, at: time + ms });
    return id;
  };
  const globals = {
    AbortController,
    setTimeout: (fn, ms) => addTimer(fn, ms, false), clearTimeout: id => timers.delete(id),
    setInterval: (fn, ms) => addTimer(fn, ms, true), clearInterval: id => timers.delete(id),
    console: Object.fromEntries(['log', 'warn', 'error'].map(level => [level, (...args) => logs.push({ level, args })])),
    async fetch(url, config = {}) {
      const request = { url, options: config };
      requests.push(request);
      if (options.fetch) return options.fetch(request);
      return response([]);
    },
  };
  const bus = loadModule('../src/utils/syncBus.ts', { 'react-native': native }, globals);
  const hookDependencies = { react, '@react-navigation/native': navigation, '../utils/syncBus': bus,
    '../context/AuthContext': auth, '../config/api': api };
  const { useRefreshRequest } = loadModule('../src/hooks/useRefreshRequest.ts', hookDependencies, globals);
  const { useLiveSync } = loadModule('../src/hooks/useLiveSync.ts', hookDependencies, globals);
  const confirmation = loadModule('../src/utils/confirmation.ts');
  const unregisterConfirmation = confirmation.registerConfirmationHost(request => {
    confirmations.push({ ...request, onConfirm: async () => {
      try { await request.onConfirm(); } finally { request.onClosed(); }
    } });
  });
  const alertModule = loadModule('../src/utils/alerts.ts', { 'react-native': native,
    './confirmation': confirmation,
    './toast': { showToast: (...args) => { alerts.push(args); return true; } } }, globals);
  const forms = new WeakMap();
  const formLibrary = {
    useForm(options) {
      const [form] = react.useState(() => {
        const methods = createFormControl({ ...options, defaultValues: { ...options.defaultValues } });
        const reset = methods.reset;
        methods.reset = (values, options) => reset(values === undefined ? undefined : { ...values }, options);
        methods.subscribe({ formState: { values: true, errors: true, isSubmitting: true, isSubmitted: true, isSubmitSuccessful: true }, callback() { dirty = true; } });
        forms.set(methods.control, methods);
        return methods;
      });
      form.control._state.mount = true;
      return { ...form, formState: form.control._formState };
    },
    // Like react-hook-form, a named watch returns that field's value and an unnamed one returns all values.
    useWatch({ control, name }) { const values = forms.get(control).getValues(); return name === undefined ? { ...values } : values[name]; },
    Controller({ control, name, rules, render }) {
      const form = forms.get(control);
      const registered = form.register(name, rules);
      return render({ field: {
        name, value: form.getValues(name), ref: registered.ref,
        onChange(value) { return registered.onChange({ target: { name, value }, type: 'change' }); },
        onBlur() { return registered.onBlur({ target: { name, value: form.getValues(name) }, type: 'blur' }); },
      }, fieldState: { error: form.control._formState.errors[name] } });
    },
  };
  const formField = ({ label, required, error, trailing, ...props }) => react.createElement('View', null,
    react.createElement('Text', null, label + (required ? ' *' : '')),
    react.createElement('TextInput', { ...props, accessibilityLabel: props.accessibilityLabel ?? label }), trailing,
    error ? react.createElement('Text', { accessibilityRole: 'alert' }, error) : null,
  );
  const dependencies = {
    ...hookDependencies, 'react-native': native,
    '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '../context/ThemeContext': { useTheme: () => ({ colors: {}, theme: 'DARK' }) },
    '../utils/alerts': alertModule,
    // The 30-second limit of the writes is covered in api-request.test.mjs; here the request goes straight to the simulated network.
    '../utils/apiRequest': { fetchWithin: (url, init) => globals.fetch(url, init), NO_ANSWER: 'Sem resposta do servidor. Confira se a ação foi feita antes de tentar de novo.' },
    '../../utils/moderation': loadModule('../src/utils/moderation.ts'),
    '../components/profile/ProfilePhotoEditor': { default: 'ProfilePhotoEditor', __esModule: true },
    '../components/ui/ToastHost': { default: () => null, __esModule: true },
    '../components/ui/ConfirmationHost': { default: () => null, __esModule: true },
    '../components/meetings/PresidentSheet': { default: 'PresidentSheet', __esModule: true },
    '../components/profile/UserAvatar': { default: 'UserAvatar', __esModule: true, forgetUserPhoto() {} },
    '../hooks/useRefreshRequest': { useRefreshRequest }, '../hooks/useLiveSync': { useLiveSync },
    'react-hook-form': formLibrary,
    '../utils/validators': loadModule('../src/utils/validators.ts'),
    '../utils/organizationForms': loadModule('../src/utils/organizationForms.ts'),
    '../components/forms/FormField': { default: formField, __esModule: true },
    '../components/forms/FormScrollView': { default: ({ children, footer, ...props }) => react.createElement('View', null,
      react.createElement('ScrollView', props, children), footer), __esModule: true },
    '../components/forms/FormButton': { default: ({ label, onPress, disabled, loading }) => react.createElement('TouchableOpacity',
      { onPress, disabled: disabled || loading, accessibilityLabel: label }, react.createElement('Text', null, label)), __esModule: true },
  };
  const uiDependencies = { react, 'react-native': native, '@react-native-vector-icons/ionicons': dependencies['@react-native-vector-icons/ionicons'],
    '../../context/ThemeContext': dependencies['../context/ThemeContext'], '../../utils/validators': dependencies['../utils/validators'],
    './FormField': dependencies['../components/forms/FormField'] };
  for (const name of ['PasswordInput', 'PasswordRules']) {
    dependencies['../components/forms/' + name] = loadModule('../src/components/forms/' + name + '.tsx', uiDependencies);
  }
  dependencies['./UserAvatar'] = loadModule('../src/components/profile/UserAvatar.tsx', { react, 'react-native': native,
    '../../context/AuthContext': auth, '../../config/api': api, '../../utils/profilePhotoData': loadModule('../src/utils/profilePhotoData.ts') }, globals);
  dependencies['../utils/adminData'] = loadModule('../src/utils/adminData.ts');
  dependencies['../hooks/useAdminOperation'] = loadModule('../src/hooks/useAdminOperation.ts', {
    ...hookDependencies, '../utils/alerts': alertModule, '../utils/adminData': dependencies['../utils/adminData'],
  }, globals);
  Object.assign(dependencies, options.dependencies);
  dependencies['../components/admin/AdminUi'] = loadModule('../src/components/admin/AdminUi.tsx', {
    react, 'react-native': native, '@react-native-vector-icons/ionicons': dependencies['@react-native-vector-icons/ionicons'],
    'react-native-safe-area-context': dependencies['react-native-safe-area-context'],
    '../ui/ToastHost': dependencies['../components/ui/ToastHost'], '../ui/ConfirmationHost': dependencies['../components/ui/ConfirmationHost'],
    '../../context/ThemeContext': dependencies['../context/ThemeContext'], '../forms/FormScrollView': dependencies['../components/forms/FormScrollView'],
    '../settings/HelpCenter': { __esModule: true, default: 'HelpCenter' }, '../../utils/helpTopics': loadModule('../src/utils/helpTopics.ts'),
  });
  for (const [name, module] of Object.entries(dependencies)) {
    if (name.startsWith('../') && !name.startsWith('../../')) dependencies[`../${name}`] = module;
  }

  function render() {
    if (!mounted || !root) return value;
    for (let attempt = 0; attempt < 30; attempt++) {
      cursor = 0; dirty = false;
      value = root();
      const queue = effectQueue; effectQueue = [];
      queue.forEach(effect => effect());
      if (!dirty) return value;
    }
    assert.fail('Render did not settle');
  }
  async function flush() {
    for (let i = 0; i < 40; i++) { await Promise.resolve(); if (dirty) render(); }
    return render();
  }
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object') return [];
    if (typeof node.type === 'function') return nodes(node.type(node.props));
    if (node.type === 'Modal' && !node.props.visible) return [];
    let children = node.props?.children;
    if (node.type === 'FlatList') children = node.props.data.length
      ? node.props.data.map((item, index) => node.props.renderItem({ item, index })) : node.props.ListEmptyComponent;
    return [node, ...nodes(children), ...nodes(node.props?.refreshControl)];
  }
  function text(node) {
    if (Array.isArray(node)) return node.map(text).join('');
    if (!node || typeof node !== 'object') return node ?? '';
    if (typeof node.type === 'function') return text(node.type(node.props));
    if (node.type === 'Modal' && !node.props.visible) return '';
    if (node.type === 'FlatList') return text(node.props.data.length
      ? node.props.data.map((item, index) => node.props.renderItem({ item, index })) : node.props.ListEmptyComponent);
    return text(node.props?.children);
  }
  function find(predicate) {
    const found = nodes(render()).find(predicate);
    assert.ok(found, 'UI control not found');
    return found.props;
  }
  const harness = {
    requests, alerts, nativeAlerts, confirmations, logs, navigationEvents, signOutCalls, api, bus, useRefreshRequest, useLiveSync, render, flush,
    get value() { return render(); },
    hook(callback) { root = callback; return render(); },
    screen(path, props = {}) {
      const component = loadModule(path, dependencies, globals).default;
      root = () => component({ ...props, route: { params }, navigation: { reset: state => navigationEvents.push(state) } });
      return render();
    },
    setSession(next) { session = { ...session, version: session.version + 1, ...next }; render(); },
    setFocus(next) { focused = next; render(); },
    setVisibility(next) { native.AppState.currentState = next; appListeners.forEach(fn => fn(next)); render(); },
    text: () => text(render()),
    all: type => nodes(render()).filter(node => node.type === type).map(node => node.props),
    input: placeholder => find(node => node.type === 'TextInput' && node.props.placeholder === placeholder),
    button: label => find(node => node.type === 'TouchableOpacity' && (text(node) === label || node.props.accessibilityLabel === label)),
    async press(label) { const result = harness.button(label).onPress(); render(); await result; await flush(); },
    async pressIcon(name) {
      const control = find(node => node.type === 'TouchableOpacity'
        && nodes(node.props.children).some(child => child.type === 'Ionicons' && child.props.name === name));
      const result = control.onPress(); render(); await result; await flush();
    },
    intervals: () => [...timers.values()].filter(timer => timer.repeat).map(timer => timer.ms),
    async advance(ms) {
      const target = time + ms;
      while (true) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, timer] = due;
        time = timer.at;
        if (timer.repeat) timer.at += timer.ms;
        else timers.delete(id);
        timer.callback(); await flush();
      }
      time = target; await flush();
    },
    unmount() { confirmations.at(-1)?.onClosed(); unregisterConfirmation(); effects.forEach(effect => effect?.cleanup?.()); mounted = false; },
  };
  return harness;
}
