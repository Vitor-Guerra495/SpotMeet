import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

function createToast() {
  const hooks = [];
  const effects = [];
  let index = 0;
  let queued = [];
  let handler;
  let closer;
  const closed = [];
  let active = true;
  let notification = 0;
  let writes = 0;
  const animations = [];
  const moves = [];
  const timers = new Map();
  let timerId = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const slot = index++;
      if (!(slot in hooks)) hooks[slot] = initial;
      return [hooks[slot], value => { writes++; hooks[slot] = value; }];
    },
    useRef(initial) { const slot = index++; return hooks[slot] ??= { current: initial }; },
    useMemo(factory, dependencies) {
      const slot = index++;
      if (!hooks[slot] || dependencies.some((value, i) => !Object.is(value, hooks[slot].dependencies[i]))) {
        hooks[slot] = { value: factory(), dependencies };
      }
      return hooks[slot].value;
    },
    useCallback(callback, dependencies) {
      const slot = index++;
      if (!hooks[slot] || dependencies.some((value, i) => !Object.is(value, hooks[slot].dependencies[i]))) {
        hooks[slot] = { callback, dependencies };
      }
      return hooks[slot].callback;
    },
    useEffect(callback, dependencies) {
      const slot = index++;
      const previous = effects[slot];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        queued.push(() => { previous?.cleanup?.(); effects[slot] = { dependencies, cleanup: callback() }; });
      }
    },
  };
  const animation = {
    View: 'AnimatedView',
    Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } },
    timing(value, config) { return { value, to: config.toValue }; },
    spring(value, config) { return { value, to: config.toValue }; },
    parallel(list) { return { start(callback) { moves.push(list); if (callback) animations.push(callback); } }; },
  };
  const { default: ToastHost } = loadModule('../src/components/ui/ToastHost.tsx', {
    react,
    'react-native': { Animated: animation, Easing: { in: value => value, out: value => value, back: value => value, quad: value => value },
      StyleSheet: { create: value => value }, Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View',
      PanResponder: { create: config => ({ panHandlers: config }) }, useWindowDimensions: () => ({ width: 400, height: 800 }) },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Ionicons' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 0 }) },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../../utils/toast': {
      registerToastHost(show, close) { handler = show; closer = close; return () => { handler = null; closer = null; }; },
      closeToast(id) { closed.push(id); },
    },
  }, {
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  function render() { index = 0; const tree = ToastHost({ active }); const queue = queued; queued = []; queue.forEach(effect => effect()); return tree; }
  function nodes(tree) { if (Array.isArray(tree)) return tree.flatMap(nodes); return tree && typeof tree === 'object' ? [tree, ...nodes(tree.props.children)] : []; }
  function text(tree) { if (Array.isArray(tree)) return tree.map(text).join(''); return tree && typeof tree === 'object' ? text(tree.props.children) : tree ?? ''; }
  render();
  return {
    show(message) { handler({ id: ++notification, variant: 'success', title: 'Sucesso', message }); render(); },
    // The toast has no close button; it hides when its timer ends.
    hide() { const [id, callback] = [...timers].at(-1); timers.delete(id); callback(); return animations.at(-1); },
    lastTimer() { return [...timers.values()].at(-1); },
    nodes: () => nodes(render()),
    text: () => text(render()), tree: render,
    writes: () => writes,
    unmount() { effects.forEach(effect => effect?.cleanup?.()); },
    handler: () => handler,
    // What this host does when another host closes a toast, and the ids this host closed for the others.
    closer: () => closer,
    closed: () => closed,
    animations: () => animations,
    timers: () => timers.size,
    moves: () => moves,
    // The card is the node that carries the gesture handlers.
    card() { return nodes(render()).find(node => node.props?.onPanResponderRelease).props; },
    drag(dx, dy) {
      const card = this.card();
      card.onPanResponderGrant({}, { dx: 0, dy: 0 });
      card.onPanResponderMove({}, { dx, dy });
      card.onPanResponderRelease({}, { dx, dy });
      return animations.at(-1);
    },
    setActive(value) { active = value; render(); },
  };
}

test('a completed hide animation removes its own toast', () => {
  const toast = createToast();
  toast.show('Primeiro aviso');
  const finish = toast.hide();
  finish({ finished: true });
  assert.equal(toast.tree(), null);
});

test('only the card takes touches, and a tap closes it', () => {
  const toast = createToast();
  toast.show('Você entrou na comissão.');
  assert.equal(toast.tree().props.pointerEvents, 'box-none');
  assert.equal(toast.card().accessibilityHint, 'Toque ou arraste para cima ou para o lado para fechar.');
  const finish = toast.drag(2, 3);
  assert.equal(toast.timers(), 0);
  finish({ finished: true });
  assert.equal(toast.tree(), null);
});

test('a drag to the side or up closes the card toward where it was dragged', () => {
  for (const [dx, dy, value, target] of [[120, 10, 'x', 400], [-90, 0, 'x', -400], [5, -40, 'y', -160]]) {
    const toast = createToast();
    toast.show('Organização criada.');
    toast.drag(dx, dy)({ finished: true });
    const [slide] = toast.moves().at(-1);
    assert.equal(slide.to, target, `${dx},${dy} goes to ${target} on ${value}`);
    assert.equal(toast.tree(), null);
  }
});

test('a toast closed by touch also leaves the other hosts; the timer and a short drag do not close it there', () => {
  const touched = createToast();
  touched.show('Saída registrada.');
  touched.drag(5, -40)({ finished: true });
  assert.deepEqual(touched.closed(), [1]);

  // The copy of the same toast in the root host, under the open sheet.
  const other = createToast();
  other.show('Saída registrada.');
  other.closer()(2);
  assert.match(other.text(), /Saída registrada/);
  assert.equal(other.timers(), 1);
  other.closer()(1);
  assert.equal(other.timers(), 0);
  other.animations().at(-1)({ finished: true });
  assert.equal(other.tree(), null);
  const count = other.animations().length;
  other.closer()(1);
  assert.equal(other.animations().length, count);
  assert.deepEqual(other.closed(), []);

  const timed = createToast();
  timed.show('Perfil salvo');
  timed.hide()({ finished: true });
  timed.show('Preferências salvas');
  timed.drag(30, 0);
  assert.deepEqual(timed.closed(), []);
  timed.unmount();
});

test('a short drag returns the card and the timer starts again', () => {
  const toast = createToast();
  toast.show('Integrante aprovado.');
  toast.drag(30, 0);
  const [back, down] = toast.moves().at(-1);
  assert.equal(back.to, 0); assert.equal(down.to, 0);
  assert.equal(toast.timers(), 1);
  assert.match(toast.text(), /Integrante aprovado/);
  toast.unmount();
});

test('a newer notification replaces the timer of the older one', () => {
  const toast = createToast();
  toast.show('Perfil salvo');
  const oldTimer = toast.lastTimer();
  toast.show('Preferências salvas');
  assert.match(toast.text(), /Preferências salvas/);
  assert.equal(toast.timers(), 1);
  assert.notEqual(toast.lastTimer(), oldTimer);
  toast.unmount();
});

test('a hidden modal host unsubscribes, clears its timer and ignores old animations', () => {
  const toast = createToast();
  toast.show('Aviso'); const finish = toast.hide();
  toast.setActive(false);
  assert.equal(toast.tree(), null);
  assert.equal(toast.handler(), null);
  assert.equal(toast.timers(), 0);
  const writes = toast.writes(); finish({ finished: true });
  assert.equal(toast.writes(), writes);
  toast.setActive(true); toast.show('Novo aviso');
  assert.match(toast.text(), /Novo aviso/); toast.unmount();
});

test('an old hide animation cannot remove a newer toast with the same title', () => {
  const toast = createToast();
  toast.show('Perfil salvo');
  const finish = toast.hide();
  toast.show('Preferências salvas');
  finish({ finished: true });
  assert.ok(toast.text().includes('Preferências salvas'));
  assert.ok(!toast.text().includes('Perfil salvo'));
});

test('a cancelled hide animation cannot clear the current toast', () => {
  const toast = createToast();
  toast.show('Aviso atual');
  toast.hide()({ finished: false });
  assert.ok(toast.text().includes('Aviso atual'));
});

test('toast cleanup removes the handler/timer and rejects animation callbacks after unmount', () => {
  const toast = createToast();
  toast.show('Aviso atual');
  const finish = toast.hide();
  toast.show('Novo aviso');
  toast.unmount();
  const writes = toast.writes();
  finish({ finished: true });
  assert.equal(toast.writes(), writes);
  assert.equal(toast.handler(), null);
  assert.equal(toast.timers(), 0);
});
