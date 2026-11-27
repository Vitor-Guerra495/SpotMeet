import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers/screen-harness.mjs';
import { createLiveHarness, response } from './helpers/live-sync-harness.mjs';

const moderation = loadModule('../src/utils/moderation.ts');
const writes = h => h.requests.filter(row => row.options.method && row.options.method !== 'GET');

for (const value of ['', 'ab', '  ', '\u00A0\u00A0\u00A0', 'abc\0def', 'abc\x7f', 'a'.repeat(501)]) {
  test(`moderation refuses invalid text of length ${value.length}`, () => assert.notEqual(moderation.validateModerationReason(value), true));
}
for (const value of ['abc', 'a'.repeat(500), '  Motivo válido  ', 'Linha um\nLinha dois', '<script>texto inerte</script>']) {
  test(`moderation accepts plain text of length ${value.length}`, () => assert.equal(moderation.validateModerationReason(value), true));
}
const org = { id: 7, name: 'Equipe QA', accessKey: '#EquipeQA', ownerId: 1, ownerName: 'Responsável', approved: true, status: 'APPROVED', myRole: 'ORG_OWNER' };
test('moderation form requires a valid editable reason and supports cancel without a write', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: () => response([org]) }); h.screen('../src/screens/admin/AdminOrganizationsScreen.tsx'); await h.flush();
  await h.press('Bloquear Organização'); await h.press('Confirmar bloqueio'); assert.equal(h.confirmations.length, 0); assert.equal(writes(h).length, 0);
  assert.match(h.text(), /3 a 500/); h.input('Explique o motivo').onChangeText('ab'); h.render(); await h.press('Confirmar bloqueio'); assert.equal(h.confirmations.length, 0);
  await h.press('Cancelar'); assert.equal(writes(h).length, 0); h.unmount();
});
test('blocking sends the typed normalized reason only after final confirmation', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => response(request.options.method ? { ...org, approved: false, status: 'BLOCKED', moderationReason: 'Motivo digitado' } : [org]) });
  h.screen('../src/screens/admin/AdminOrganizationsScreen.tsx'); await h.flush(); await h.press('Bloquear Organização');
  h.input('Explique o motivo').onChangeText('  Motivo digitado  '); h.render(); await h.press('Confirmar bloqueio'); assert.equal(writes(h).length, 0);
  await h.confirmations.at(-1).onConfirm(); await h.flush(); assert.deepEqual(JSON.parse(writes(h)[0].options.body), { approved: false, justification: 'Motivo digitado' }); h.unmount();
});
for (const userId of [1, 2]) {
  test(`organization reason is displayed only for the owner in user ${userId} UI`, async () => {
    const h = createLiveHarness({ session: { userId }, fetch: request => response(request.url.endsWith('/mine') ? [{ ...org, status: 'REJECTED', approved: false, moderationReason: 'Motivo reservado' }] : []) });
    h.screen('../src/screens/OrganizationScreen.tsx'); await h.flush();
    if (userId === 1) assert.match(h.text(), /Motivo reservado/); else assert.doesNotMatch(h.text(), /Motivo reservado/); h.unmount();
  });
}
test('a resubmitted organization shows the previous reason and the owner justification on the approval card', async () => {
  const pending = { ...org, approved: false, status: 'PENDING', moderationReason: 'Nome inadequado', resubmittedAt: '2026-11-25T01:57:50', resubmissionNote: 'Nome corrigido' };
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, params: { initialTab: 'pending' }, fetch: () => response([pending]) });
  h.screen('../src/screens/admin/AdminOrganizationsScreen.tsx'); await h.flush();
  assert.match(h.text(), /Motivo da recusa anterior: Nome inadequado/); assert.match(h.text(), /Justificativa do dono: Nome corrigido/);
  assert.doesNotMatch(h.text(), /Veja a justificativa/); h.unmount();
});
