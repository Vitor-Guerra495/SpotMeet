import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveHarness } from './helpers/live-sync-harness.mjs';
import { photoData, emptyPhoto } from './helpers/profile-photo-harness.mjs';

function editor(options = {}) {
  const calls = [];
  const photo = { photo: options.photo ?? emptyPhoto(), draft: null, busy: null, error: '', loaded: true,
    async refresh() { calls.push('refresh'); }, async select(source) { calls.push(source); }, async save() { calls.push('save'); },
    async remove() { calls.push('remove'); }, discard() { calls.push('discard'); }, cancelRequest() { calls.push('cancel'); }, ...options.state };
  const h = createLiveHarness({ dependencies: { '../../context/ProfilePhotoContext': { useProfilePhoto: () => photo } } });
  h.screen('../src/components/profile/ProfilePhotoEditor.tsx', { name: 'Photo User', disabled: options.disabled ?? false });
  return { h, photo, calls };
}
test('the empty profile shows the initial and offers gallery and camera without a remove action', async () => {
  const { h, calls } = editor(); await h.flush(); assert.equal(h.all('Image').length, 0);
  assert.ok(h.all('View').some(row => row.accessibilityLabel === 'Avatar da conta, sem foto'));
  await h.press('Galeria'); await h.press('Câmera'); assert.deepEqual(calls, ['refresh', 'library', 'camera']);
  assert.throws(() => h.button('Remover foto')); h.unmount(); assert.equal(calls.at(-1), 'cancel');
});
test('the saved photo uses a data image without a public URL or authorization in the image source', async () => {
  const { h } = editor({ photo: photoData() }); await h.flush();
  const source = h.all('Image')[0].source; assert.equal(source.uri, 'data:image/jpeg;base64,/9j/AA=='); assert.deepEqual(Object.keys(source), ['uri']);
  assert.ok(h.button('Remover foto')); h.unmount();
});
test('a selected draft offers its own explicit save and cancel actions', async () => {
  const { h, calls } = editor({ state: { draft: { uri: 'file:///cache/draft.jpg' } } }); await h.flush();
  assert.equal(h.all('Image')[0].accessibilityLabel, 'Prévia da nova foto de perfil');
  assert.throws(() => h.button('Galeria')); await h.press('Salvar foto'); await h.press('Cancelar foto');
  assert.deepEqual(calls, ['refresh', 'save', 'discard']); h.unmount();
});
test('removal needs the app confirmation and cancellation sends no delete', async () => {
  const { h, calls } = editor({ photo: photoData() }); await h.flush(); await h.press('Remover foto');
  assert.equal(h.confirmations.length, 1); assert.equal(h.confirmations[0].confirmText, 'Remover');
  assert.equal(h.confirmations[0].destructive, true); assert.equal(calls.includes('remove'), false);
  h.confirmations[0].onClosed(); await h.press('Remover foto');
  await h.confirmations[1].onConfirm(); assert.equal(calls.filter(row => row === 'remove').length, 1); h.unmount();
});
test('a confirmation captured before account replacement cannot remove any photo', async () => {
  const { h, calls } = editor({ photo: photoData() }); await h.flush(); await h.press('Remover foto');
  const confirm = h.confirmations[0].onConfirm; h.setSession({ token: 'another-session', userId: 2 }); await confirm();
  assert.equal(calls.includes('remove'), false); h.unmount();
});
for (const options of [{ disabled: true }, { state: { busy: 'save' } }, { state: { busy: 'load' } }]) {
  test('disabled or busy photo controls cannot start selection or removal', async () => {
    const { h, calls } = editor({ ...options, photo: photoData() }); await h.flush();
    assert.equal(h.button('Galeria').disabled, true); await h.press('Galeria'); await h.press('Câmera'); await h.press('Remover foto');
    assert.equal(h.confirmations.length, 0); assert.deepEqual(calls, ['refresh']); h.unmount();
  });
}
test('load failure offers retry and preserves generic user feedback', async () => {
  const { h, calls } = editor({ state: { error: 'Não foi possível carregar a foto. Tente novamente.', loaded: false } }); await h.flush();
  assert.match(h.text(), /Não foi possível carregar/); await h.press('Recarregar foto'); assert.deepEqual(calls, ['refresh', 'refresh']); h.unmount();
});
test('native image load failure falls back to the initial and can retry', async () => {
  const { h } = editor({ photo: photoData() }); await h.flush(); h.all('Image')[0].onError(); h.render();
  assert.equal(h.all('Image').length, 0); assert.match(h.text(), /Não foi possível exibir/);
  await h.press('Tentar exibir foto'); assert.equal(h.all('Image').length, 1); h.unmount();
});
