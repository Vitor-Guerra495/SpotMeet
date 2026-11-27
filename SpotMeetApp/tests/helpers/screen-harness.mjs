import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createFormControl } from 'react-hook-form';

const testDirectory = new URL('../', import.meta.url);

export function loadModule(path, dependencies = {}, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, testDirectory), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    ...globals,
  });
  return exports;
}

// Views, navigation, effects and network are simulated; handlers execute the actual screen code.
export function createScreen(path, initialParams = {}, options = {}) {
  let params = initialParams;
  const state = [];
  const effects = [];
  let pendingEffects = [];
  let hookIndex = 0;
  let changed = false;
  // A screen may register several focus effects; each keeps its own latest callback and cleanup.
  let focusIndex = 0;
  const focusHandlers = [];
  let focusCleanups = [];
  const focusStarted = new Set();
  let nextTimer = 0;
  const timers = new Map();
  let time = 0;
  const timeouts = new Map();
  const requests = [];
  const alerts = [];
  const confirmations = [];
  const sessions = [];
  const navigationCalls = [];
  const navigationEvents = [];
  const signOutCalls = [];
  const nativeAlerts = [];
  const react = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } }; },
    useState(initial) {
      const index = hookIndex++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => {
        const next = typeof value === 'function' ? value(state[index]) : value;
        if (!Object.is(state[index], next)) changed = true;
        state[index] = next;
      }];
    },
    useRef(initial) { return react.useState({ current: initial })[0]; },
    useEffect(callback, dependencies) {
      const index = hookIndex++;
      if (!options.effects) return;
      const previous = effects[index];
      if (!previous || !dependencies || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        pendingEffects.push(() => {
          previous?.cleanup?.();
          effects[index] = { dependencies, cleanup: callback() };
        });
      }
    },
    useCallback(callback) { return callback; },
    useMemo(factory) { return factory(); },
    forwardRef(render) { return props => render(props, props.ref); },
  };
  const native = Object.fromEntries([
    'View', 'Text', 'TextInput', 'TouchableOpacity', 'ActivityIndicator', 'ScrollView',
    'Image', 'Modal', 'KeyboardAvoidingView',
  ].map(name => [name, name]));
  native.StyleSheet = { create: styles => styles };
  native.Platform = { OS: 'android' };
  native.Alert = { alert: (...args) => nativeAlerts.push(args) };
  native.BackHandler = { addEventListener: () => ({ remove() {} }) };
  native.Animated = {
    Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } interpolate() { return this; } },
    event: () => () => {}, View: 'View', ScrollView: 'ScrollView', timing: () => ({ start: done => done?.() }),
  };
  const forms = new WeakMap();
  const formLibrary = {
    useForm(options) {
      const [form] = react.useState(() => {
        const methods = createFormControl({ ...options, defaultValues: { ...options.defaultValues } });
        const reset = methods.reset;
        methods.reset = (values, options) => reset(values === undefined ? undefined : { ...values }, options);
        methods.subscribe({ formState: { values: true, errors: true }, callback() { changed = true; } });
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
        onChange(value) { form.setValue(name, value, { shouldDirty: true }); },
        onBlur() { return registered.onBlur({ target: { name, value: form.getValues(name) }, type: 'blur' }); },
      }, fieldState: { error: form.control._formState.errors[name] } });
    },
  };
  const formField = ({ label, required, error, trailing, ...props }) => react.createElement('View', null,
    react.createElement('Text', null, label + (required ? ' *' : '')),
    react.createElement('TextInput', { ...props, accessibilityHint: error }),
    trailing,
    error ? react.createElement('Text', { accessibilityRole: 'alert' }, error) : null,
  );
  const dependencies = {
    react,
    'react-hook-form': formLibrary,
    'react-native': native,
    '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@react-navigation/native': { useIsFocused: () => !!options.focus, useFocusEffect(callback) {
      const index = focusIndex++;
      focusHandlers[index] = callback;
      if (options.focus && !focusStarted.has(index)) {
        focusStarted.add(index);
        pendingEffects.push(() => { focusCleanups[index] = callback(); });
      }
    } },
    '../context/AuthContext': { useAuth: () => options.auth?.() ?? ({
      token: 'test-session', role: 'USER',
      signIn: session => sessions.push(session),
      signOut: () => signOutCalls.push(true), updateSession() {},
      getSession: () => ({ token: 'test-session', version: 0 }),
    }) },
    '../context/ThemeContext': { useTheme: () => options.theme ?? ({ theme: 'DARK', colors: {}, setTheme() {} }) },
    '../config/api': { API_BASE_URL: options.apiBaseUrl ?? 'https://api.example.com' },
    '../utils/alerts': {
      showAlert: (...args) => alerts.push(args),
      confirmAction: (title, message, onConfirm, confirmText, destructive, onClosed) => confirmations.push({ title, message, onConfirm, confirmText, destructive, onClosed }),
    },
    '../utils/syncBus': { notifySync() {}, isAppVisible: () => true, subscribeVisibility: () => () => {} },
    '../utils/validators': loadModule('../src/utils/validators.ts'),
    '../../utils/moderation': loadModule('../src/utils/moderation.ts'),
    '../components/profile/ProfilePhotoEditor': { default: 'ProfilePhotoEditor', __esModule: true },
    '../components/ui/ToastHost': { default: () => null, __esModule: true },
    '../components/ui/ConfirmationHost': { default: () => null, __esModule: true },
    '../components/auth/AuthLayout': { default: 'AuthLayout', __esModule: true },
    '../components/auth/ServerSettings': { default: 'ServerSettings', __esModule: true },
    '../../assets/icone.jpeg': 'test-image',
    '../utils/googleSignIn': { signInWithGoogle: async () => options.google?.()
      ?? { status: 'unavailable', message: 'O login com Google está disponível apenas no aplicativo Android.' } },
    '../context/ProfilePhotoContext': { useProfilePhoto: () => options.profilePhoto ?? ({
      photo: null, draft: null, busy: null, error: '', loaded: true,
      refresh: async () => {}, select: async () => {}, save: async () => true, remove: async () => {}, discard() {}, cancelRequest() {},
    }) },
    '../components/profile/UserAvatar': { __esModule: true, default: 'UserAvatar', forgetUserPhoto() {} },
    '../context/BiometricContext': { useBiometric: () => options.biometric ?? ({
      confirmIdentity: async () => true, keepForPasswordChange: async () => {},
    }) },
    '../utils/confirmation': { requestConfirmation: request => confirmations.push(request) },
    '../utils/leaveGuard': { setLeaveGuard: () => () => {}, interceptLeave: () => false },
    '../utils/meetingLinks': { openMeeting() {} },
    '../components/settings/AttendanceReport': { __esModule: true, default: 'AttendanceReport' },
    '../components/settings/HelpCenter': { __esModule: true, default: 'HelpCenter' },
    '../utils/helpTopics': loadModule('../src/utils/helpTopics.ts'),
  };
  const uiDependencies = {
    react, 'react-native': native, '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    '../../context/ThemeContext': dependencies['../context/ThemeContext'],
    '../../utils/validators': dependencies['../utils/validators'],
    './FormField': { default: formField, __esModule: true },
    '../auth/AuthInputFocus': { useAuthCompactLayout: () => false },
  };
  dependencies['../components/forms/FormField'] = { default: formField, __esModule: true };
  dependencies['../components/forms/FormScrollView'] = { __esModule: true, default: ({ children, footer }) =>
    react.createElement('View', null, children, footer),
  };
  for (const name of ['PasswordInput', 'PasswordRules', 'FormButton']) {
    dependencies['../components/forms/' + name] = loadModule('../src/components/forms/' + name + '.tsx', uiDependencies);
  }
  dependencies['../components/forms/OtpInput'] = { __esModule: true, default: ({ label, error, ...props }) =>
    formField({ ...props, label, required: true, error, maxLength: 6, keyboardType: 'number-pad' }),
  };
  dependencies['../components/auth/BiometricSettings'] = { __esModule: true,
    default: () => react.createElement('View', null, react.createElement('Text', null, 'Bloqueio biométrico'),
      react.createElement('Text', null, 'Desligado')),
  };
  const screenGlobals = {
    async fetch(url, requestOptions) {
      const request = { url, options: requestOptions, body: requestOptions.body ? JSON.parse(requestOptions.body) : undefined };
      requests.push(request);
      if (options.fetch) return options.fetch(url, requestOptions);
      const response = await options.respond?.(request) ?? {};
      const body = response.body ?? { success: true };
      return {
        ok: response.ok ?? true,
        status: response.status ?? 200,
        json: async () => body,
        text: async () => JSON.stringify(body),
      };
    },
    setInterval(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearInterval(id) { timers.delete(id); },
    setTimeout(callback, delay) { const id = ++nextTimer; timeouts.set(id, { callback, at: time + delay }); return id; },
    clearTimeout(id) { timeouts.delete(id); },
  };
  // The 30-second limit of the writes is covered in api-request.test.mjs; here the request goes straight to the simulated network.
  dependencies['../utils/apiRequest'] = { fetchWithin: (url, init = {}) => screenGlobals.fetch(url, init),
    NO_ANSWER: 'Sem resposta do servidor. Confira se a ação foi feita antes de tentar de novo.' };
  dependencies['../utils/adminData'] = loadModule('../src/utils/adminData.ts');
  dependencies['../hooks/useAdminOperation'] = loadModule('../src/hooks/useAdminOperation.ts', dependencies, screenGlobals);
  dependencies['../components/admin/AdminUi'] = loadModule('../src/components/admin/AdminUi.tsx', {
    ...uiDependencies, 'react-native-safe-area-context': dependencies['react-native-safe-area-context'],
    '../ui/ToastHost': dependencies['../components/ui/ToastHost'], '../ui/ConfirmationHost': dependencies['../components/ui/ConfirmationHost'],
    '../forms/FormScrollView': dependencies['../components/forms/FormScrollView'],
    '../settings/HelpCenter': { __esModule: true, default: 'HelpCenter' }, '../../utils/helpTopics': loadModule('../src/utils/helpTopics.ts'),
  });
  for (const [name, value] of Object.entries(dependencies)) {
    if (name.startsWith('../') && !name.startsWith('../../')) dependencies[`../${name}`] = value;
  }
  const screen = loadModule(path, dependencies, screenGlobals).default;

  function render() {
    for (let attempt = 0; attempt < 10; attempt++) {
      changed = false;
      hookIndex = 0;
      focusIndex = 0;
      const tree = screen({ route: { params }, navigation: {
        navigate: (...args) => {
          navigationCalls.push(args);
          navigationEvents.push({ method: 'navigate', args });
        },
        reset: (...args) => {
          navigationCalls.push(args);
          navigationEvents.push({ method: 'reset', args });
        },
      } });
      const queue = pendingEffects;
      pendingEffects = [];
      queue.forEach(effect => effect());
      if (!changed) return tree;
    }
    assert.fail('Screen did not settle after effects');
  }
  function blur() {
    const cleanups = focusCleanups;
    focusCleanups = [];
    cleanups.forEach(cleanup => cleanup?.());
  }
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    if (!value || typeof value !== 'object') return [];
    if (typeof value.type === 'function') return nodes(value.type(value.props));
    return [value, ...nodes(value.props?.children)];
  }
  function text(value) {
    if (Array.isArray(value)) return value.map(text).join('');
    if (!value || typeof value !== 'object') return value ?? '';
    if (typeof value.type === 'function') return text(value.type(value.props));
    return text(value.props?.children);
  }
  return {
    requests, alerts, confirmations, sessions, navigationCalls, navigationEvents, signOutCalls, nativeAlerts,
    text: () => text(render()),
    inlineErrors: () => nodes(render()).filter(node => node.type === 'Text'
      && node.props.accessibilityRole === 'alert').map(text),
    button(label) {
      const button = nodes(render()).find(node => node.type === 'TouchableOpacity'
        && (text(node) === label || node.props.accessibilityLabel === label));
      assert.ok(button, `Missing button: ${label}`);
      return button.props;
    },
    modal() {
      const modal = nodes(render()).find(node => node.type === 'Modal');
      assert.ok(modal, 'Missing modal');
      return modal.props;
    },
    input(placeholder) {
      const input = nodes(render()).find(node => node.type === 'TextInput' && node.props.placeholder === placeholder);
      assert.ok(input, `Missing input: ${placeholder}`);
      return input.props;
    },
    // OtpInput has no placeholder; each screen shows at most one six-digit code field.
    codeInput() {
      const input = nodes(render()).find(node => node.type === 'TextInput'
        && node.props.keyboardType === 'number-pad' && node.props.maxLength === 6);
      assert.ok(input, 'Missing code input');
      return input.props;
    },
    // Settings opens on its menu; the profile, security and status forms are sections reached from it.
    async waitForMenu() {
      for (let attempt = 0; attempt < 50; attempt++) {
        const button = nodes(render()).find(node => node.type === 'TouchableOpacity' && node.props.accessibilityLabel === 'Abrir o Perfil');
        if (button) return button.props;
        await Promise.resolve();
      }
      assert.fail('Settings menu did not load');
    },
    async openProfile() {
      await (await this.waitForMenu()).onPress();
      return this.waitForInput('Digite seu nome completo');
    },
    async openSection(label) {
      const inMenu = nodes(render()).some(node => node.type === 'TouchableOpacity' && node.props.accessibilityLabel === label);
      if (!inMenu) await this.press('Voltar a Ajustes');
      await this.press(label);
    },
    async waitForInput(placeholder) {
      for (let attempt = 0; attempt < 50; attempt++) {
        const input = nodes(render()).find(node => node.type === 'TextInput' && node.props.placeholder === placeholder);
        if (input) return input.props;
        await Promise.resolve();
      }
      assert.fail(`Input did not become available: ${placeholder}`);
    },
    async press(label) {
      const button = nodes(render()).find(node => node.type === 'TouchableOpacity'
        && (text(node) === label || node.props.accessibilityLabel === label));
      assert.ok(button, `Missing button: ${label}`);
      await button.props.onPress();
    },
    async pressIcon(name) {
      const button = nodes(render()).find(node => node.type === 'TouchableOpacity'
        && nodes(node.props.children).some(child => child.type === 'Ionicons' && child.props.name === name));
      assert.ok(button, `Missing icon button: ${name}`);
      await button.props.onPress();
    },
    updateParams(nextParams) { params = nextParams; render(); },
    unmount() { effects.forEach(effect => effect?.cleanup?.()); blur(); },
    blur,
    refocus() { render(); blur(); focusCleanups = focusHandlers.map(handler => handler?.()); render(); },
    activeTimers() { render(); return timers.size; },
    tickTimers() { render(); [...timers.values()].forEach(callback => callback()); render(); },
    advanceTime(ms) {
      time += ms;
      for (const [id, timer] of [...timeouts]) {
        if (timer.at <= time) { timeouts.delete(id); timer.callback(); }
      }
      render();
    },
  };
}
