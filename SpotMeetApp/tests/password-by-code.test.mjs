import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const session = {
  token: 'test-session', role: 'USER', name: 'Test User', email: 'user@example.com',
  userId: 1, emailVerified: true,
};
const codeLink = 'Entrou com o Google ou esqueceu a senha atual? Receber código por e-mail';

async function security(respond) {
  const auth = createAuth(session);
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true, auth: auth.value,
    respond: request => request.options.method === 'GET'
      ? { body: { id: 1, name: 'Test User', email: 'user@example.com', preferredTheme: 'DARK', availabilityStatus: 'PRESENT' } }
      : respond?.(request) ?? { body: { success: true } },
  });
  await screen.waitForMenu();
  await screen.openSection('Segurança');
  return { screen, auth };
}

function fillNewPassword(screen, next = 'Another2', confirm = next) {
  screen.input('Digite a nova senha').onChangeText(next);
  screen.input('Repita a nova senha').onChangeText(confirm);
}

test('the code option replaces the current password field and sends the code to the account e-mail', async () => {
  const { screen } = await security();
  await screen.press(codeLink);
  assert.throws(() => screen.input('Digite sua senha atual'));
  assert.ok(screen.text().includes('O código será enviado para user@example.com.'));
  assert.ok(!screen.text().includes('Código do e-mail *'));
  await screen.press('Enviar código');
  const request = screen.requests.at(-1);
  assert.ok(request.url.endsWith('/auth/forgot-password'));
  assert.equal(request.options.method, 'POST');
  assert.deepEqual(request.body, { email: 'user@example.com' });
  assert.ok(screen.text().includes('Código do e-mail *'));
  assert.equal(screen.codeInput().value, '');
  assert.ok(screen.text().includes('Reenviar código em 60s'));
  await screen.press('Usar a senha atual');
  assert.equal(screen.input('Digite sua senha atual').value, '');
});

test('defining the password by code resets it and ends the session', async () => {
  const { screen, auth } = await security(request => request.url.endsWith('/auth/reset-password')
    ? { body: { success: true, message: 'Senha redefinida com sucesso!' } } : { body: { success: true } });
  await screen.press(codeLink);
  await screen.press('Enviar código');
  await screen.codeInput().onChangeText('012345');
  fillNewPassword(screen);
  await screen.press('Definir Senha');
  const request = screen.requests.at(-1);
  assert.ok(request.url.endsWith('/auth/reset-password'));
  assert.equal(request.options.method, 'POST');
  assert.deepEqual(request.body, { email: 'user@example.com', token: '012345', newPassword: 'Another2' });
  assert.equal(auth.value().isAuthenticated, false);
  assert.deepEqual(screen.alerts.at(-1), ['Sucesso', 'Senha definida. Entre novamente com a nova senha.']);
});

test('a wrong code keeps the session and shows the server message on the code', async () => {
  const { screen, auth } = await security(request => request.url.endsWith('/auth/reset-password')
    ? { ok: false, status: 400, body: { success: false, message: 'Código de recuperação incorreto.' } } : { body: { success: true } });
  await screen.press(codeLink);
  await screen.press('Enviar código');
  await screen.codeInput().onChangeText('999999');
  fillNewPassword(screen);
  await screen.press('Definir Senha');
  assert.equal(auth.value().isAuthenticated, true);
  assert.ok(screen.text().includes('Código de recuperação incorreto.'));
});

test('without a sent code or with different passwords nothing is sent', async () => {
  const { screen } = await security();
  await screen.press(codeLink);
  fillNewPassword(screen);
  const before = screen.requests.length;
  await screen.press('Definir Senha');
  assert.equal(screen.requests.length, before);
  assert.ok(screen.text().includes('Enviar código'));
  await screen.press('Enviar código');
  await screen.codeInput().onChangeText('012345');
  fillNewPassword(screen, 'Another2', 'Another3');
  const sent = screen.requests.length;
  await screen.press('Definir Senha');
  assert.equal(screen.requests.length, sent);
});

test('the change password button stays in the password section, before the biometric lock', async () => {
  const { screen } = await security();
  const text = screen.text();
  assert.ok(text.indexOf('Alterar Senha') < text.indexOf('Bloqueio biométrico'));
});
