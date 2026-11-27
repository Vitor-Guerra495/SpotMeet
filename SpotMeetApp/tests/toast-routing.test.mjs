import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

test('root and native modal hosts receive the same notification without replacing each other', () => {
  const bus = loadModule('../src/utils/toast.ts');
  const root = [], modal = [];
  assert.equal(bus.showToast('Aviso', 'Sem host'), false);
  const rootOff = bus.registerToastHost(value => root.push(value));
  const modalOff = bus.registerToastHost(value => modal.push(value));
  assert.equal(bus.showToast('Sucesso', 'Perfil salvo'), true);
  assert.equal(root[0], modal[0]); assert.equal(root[0].variant, 'success');
  modalOff(); modalOff(); bus.showToast('Erro', 'Segundo aviso');
  assert.equal(root.length, 2); assert.equal(modal.length, 1); assert.notEqual(root[0].id, root[1].id);
  assert.equal(root[1].variant, 'error'); assert.equal(bus.isToastHostMounted(), true);
  rootOff(); assert.equal(bus.isToastHostMounted(), false);
});

test('a toast closed in one host is closed in every host still registered', () => {
  const bus = loadModule('../src/utils/toast.ts'); const closed = [];
  const rootOff = bus.registerToastHost(() => {}, id => closed.push(['root', id]));
  const modalOff = bus.registerToastHost(() => {}, id => closed.push(['modal', id]));
  bus.closeToast(3);
  assert.deepEqual(closed, [['root', 3], ['modal', 3]]);
  modalOff(); bus.closeToast(4);
  assert.deepEqual(closed.at(-1), ['root', 4]); assert.equal(closed.length, 3);
  rootOff(); bus.closeToast(5); assert.equal(closed.length, 3);
});

test('removing an older host does not disconnect a newer modal or leak deliveries after cleanup', () => {
  const bus = loadModule('../src/utils/toast.ts'); const messages = [];
  const rootOff = bus.registerToastHost(() => assert.fail('Old host received a toast'));
  const modalOff = bus.registerToastHost(value => messages.push(value));
  rootOff(); assert.equal(bus.showToast('Informação', 'Atualizado', 'info'), true);
  assert.equal(messages.length, 1); modalOff();
  assert.equal(bus.showToast('Informação', 'Encerrado'), false); assert.equal(messages.length, 1);
});
