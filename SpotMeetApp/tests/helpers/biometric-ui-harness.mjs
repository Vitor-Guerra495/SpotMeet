import assert from 'node:assert/strict';
import { loadModule } from './screen-harness.mjs';

// Executes the real biometric views; native authentication is controlled by the provider harness.
export function createBiometricUi(path, setup, options = {}) {
  const slots = [], effects = [];
  let cursor = 0, pending = [], focused = true;
  const confirmations = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useState(initial) {
      const slot = slots[cursor++] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useEffect(callback, dependencies) {
      const i = cursor++, previous = effects[i];
      if (!previous || dependencies.some((value, j) => !Object.is(value, previous.dependencies[j]))) {
        pending.push(() => { previous?.cleanup?.(); effects[i] = { dependencies, cleanup: callback() }; });
      }
    },
  };
  const native = Object.fromEntries(['View', 'Text', 'TouchableOpacity', 'ScrollView', 'ActivityIndicator', 'Modal', 'Image'].map(name => [name, name]));
  native.StyleSheet = { create: styles => styles };
  const theme = { useTheme: () => ({ colors: { background: '#121212', text: '#FFFFFF', primary: '#5C6BC0' } }) };
  const dependencies = {
    react, 'react-native': native, '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 16 }) },
    '@react-navigation/native': { useIsFocused: () => focused },
    '../../context/ThemeContext': theme,
    '../../context/BiometricContext': { useBiometric: setup.value },
    '../../context/AuthContext': { useAuth: setup.auth.value },
    '../../utils/biometricSession': setup.utility,
    '../auth/AuthInputFocus': { useAuthCompactLayout: () => false },
    // The confirmation is accepted at once; the requests stay in `confirmations` for the assertions.
    '../../utils/alerts': { confirmAction: (title, message, onConfirm, confirmText) => { confirmations.push({ title, message, confirmText }); return onConfirm(); } },
    '../ui/ConfirmationHost': { default: 'ConfirmationHost', __esModule: true },
    '../../../assets/splash-icon.png': 'splash-icon.png',
  };
  dependencies['../forms/FormButton'] = loadModule('../src/components/forms/FormButton.tsx', dependencies);
  const component = loadModule(path, dependencies).default;
  function render() {
    cursor = 0;
    const tree = component({ children: 'Sensitive protected content', ...options });
    const queue = pending; pending = []; queue.forEach(effect => effect());
    return tree;
  }
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object') return [];
    if (node.type === 'Modal' && !node.props.visible) return [];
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
  // An opaque modal on screen covers the content under it, as on the device.
  function visibleText(tree) {
    const covers = nodes(tree).filter(node => node.type === 'Modal' && !node.props.transparent);
    return covers.length ? covers.map(text).join('') : text(tree);
  }
  return {
    render, confirmations,
    text: () => visibleText(render()),
    button(label) {
      const node = nodes(render()).find(node => node.type === 'TouchableOpacity'
        && (node.props.accessibilityLabel === label || text(node) === label));
      assert.ok(node, `Missing biometric control: ${label}`); return node.props;
    },
    modals: () => nodes(render()).filter(node => node.type === 'Modal').map(node => node.props),
    async press(label) { await this.button(label).onPress(); await setup.flush(); render(); },
    setFocus(value) { focused = value; render(); },
    unmount() { effects.forEach(effect => effect?.cleanup?.()); },
  };
}
