import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const session = {
  token: 'test-session', role: 'USER', name: 'Test User', email: 'user@example.com',
  userId: 1, emailVerified: true,
};

// Ajustes > Segurança with the profile already read; `respond` answers the DELETE.
async function security(respond) {
  const auth = createAuth(session);
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true, auth: auth.value,
    respond: request => request.options.method === 'GET'
      ? { body: { id: 1, name: 'Test User', email: 'user@example.com', preferredTheme: 'DARK', availabilityStatus: 'PRESENT' } }
      : respond?.(request) ?? { body: { success: true, message: 'Conta excluída.' } },
  });
  await screen.waitForMenu();
  await screen.openSection('Segurança');
  return { screen, auth };
}

const deletions = screen => screen.requests.filter(request => request.options?.method === 'DELETE');

test('the account is deleted only after EXCLUIR is typed, and the session ends at once', async () => {
  const { screen, auth } = await security();
  assert.match(screen.text(), /EXCLUIR CONTA/);
  assert.match(screen.text(), /"Usuário excluído"/);
  assert.equal(screen.button('Excluir minha conta').disabled, true);
  await screen.press('Excluir minha conta');
  assert.equal(deletions(screen).length, 0);

  screen.input('EXCLUIR').onChangeText('excluir');
  assert.equal(screen.button('Excluir minha conta').disabled, true, 'the word is typed in capital letters');
  screen.input('EXCLUIR').onChangeText('EXCLUIR');
  assert.equal(screen.button('Excluir minha conta').disabled, false);
  await screen.press('Excluir minha conta');

  const [request] = deletions(screen);
  assert.ok(request.url.endsWith('/users/me'));
  assert.equal(request.options.headers.Authorization, 'Bearer test-session');
  assert.deepEqual(request.body, { confirmation: 'EXCLUIR' });
  assert.equal(auth.value().token, null);
  assert.equal(auth.value().isAuthenticated, false);
  const reset = screen.navigationEvents.at(-1).args[0];
  assert.equal(reset.routes[0].name, 'Auth');
  assert.equal(reset.routes[0].params.mode, 'login');
  assert.deepEqual(screen.alerts.at(-1), ['Conta excluída', 'Sua conta foi excluída e a sessão foi encerrada em todos os aparelhos.']);
});

test('a refusal from the server keeps the session and shows the reason', async () => {
  const owner = 'Você é dono de uma organização. Passe a posse para outra pessoa ou exclua a organização antes de excluir a conta.';
  const { screen, auth } = await security(() => ({ ok: false, status: 409, body: { message: owner } }));
  screen.input('EXCLUIR').onChangeText('EXCLUIR');
  await screen.press('Excluir minha conta');
  assert.equal(auth.value().token, 'test-session');
  assert.deepEqual(screen.inlineErrors(), [owner]);
  assert.equal(screen.navigationEvents.length, 0);
});

test('without an answer the session stays and the person is told to check before trying again', async () => {
  const { screen, auth } = await security(() => Promise.reject(new TypeError('Network request failed')));
  screen.input('EXCLUIR').onChangeText('EXCLUIR');
  await screen.press('Excluir minha conta');
  assert.equal(auth.value().token, 'test-session');
  assert.deepEqual(screen.inlineErrors(), ['Sem resposta do servidor. Confira se a ação foi feita antes de tentar de novo.']);
});

test('leaving Segurança clears the typed word', async () => {
  const { screen } = await security();
  screen.input('EXCLUIR').onChangeText('EXCLUIR');
  await screen.openSection('Abrir o Perfil');
  await screen.openSection('Segurança');
  assert.equal(screen.input('EXCLUIR').value, '');
  assert.equal(screen.button('Excluir minha conta').disabled, true);
});
