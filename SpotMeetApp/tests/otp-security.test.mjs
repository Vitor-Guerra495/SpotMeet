import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';

const legacyResponse = { body: {
  success: true, devCode: '012345', warning: 'Código de teste',
  message: 'Código de teste 012345', delivered: false,
} };

function auth(params, respond = () => legacyResponse) {
  return createScreen('../src/screens/AuthScreen.tsx', params, { effects: true, respond });
}

function assertGenericAlert(screen) {
  assert.deepEqual(screen.alerts.at(-1), ['Código enviado', 'Verifique o seu e-mail.']);
  assert.equal(screen.text().includes('Código OTP de Teste'), false);
}

function finishCooldown(screen) {
  for (let seconds = 0; seconds < 60; seconds++) screen.tickTimers();
}

for (const mode of ['verify', 'otp']) {
  test(`${mode} ignores code values passed through navigation`, () => {
    const screen = auth({ mode, email: 'user@example.com', devCode: '012345', token: '012345' });
    assert.equal(screen.codeInput().value, '');
    screen.updateParams({ mode, email: 'user@example.com', devCode: '654321', token: '654321' });
    assert.equal(screen.codeInput().value, '');
    assert.equal(screen.text().includes('Código OTP de Teste'), false);
  });
}

test('registration requires manual typing and ignores legacy debug responses', async () => {
  const screen = auth({ mode: 'register' });
  screen.input('Nome completo').onChangeText('Test User');
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  screen.input('Repita a senha').onChangeText('Example1');
  await screen.press('Criar Conta');
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
  await screen.press('Confirmar e Ativar Conta');
  assert.equal(screen.requests.length, 1);
});

test('verification resend clears the old typed code without prefilling the new one', async () => {
  const screen = auth({ mode: 'verify', email: 'user@example.com' });
  screen.codeInput().onChangeText('65432');
  await screen.press('Reenviar código por E-mail');
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
});

for (const body of [{ success: true }, { success: true, delivered: true }, legacyResponse.body]) {
  test(`recovery displays the same result with response keys ${Object.keys(body).join(', ')}`, async () => {
    const screen = auth({ mode: 'forgot', email: 'user@example.com' }, () => ({ body }));
    await screen.press('Enviar Código por E-mail');
    assert.equal(screen.codeInput().value, '');
    assertGenericAlert(screen);
    assert.equal(screen.text().includes('Voltar ao Login'), false);
  });
}

test('recovery resend clears the previous code and preserves the email', async () => {
  const screen = auth({ mode: 'forgot', email: 'user@example.com' });
  await screen.press('Enviar Código por E-mail');
  screen.codeInput().onChangeText('65432');
  finishCooldown(screen);
  await screen.press('Não recebeu? Reenviar código');
  assert.equal(screen.codeInput().value, '');
  assert.equal(screen.requests[1].body.email, 'user@example.com');
  assertGenericAlert(screen);
});

test('recovery keeps its three steps without direct login links after the email step', async () => {
  const screen = auth({ mode: 'otp', email: 'user@example.com' });
  assert.equal(screen.text().includes('Voltar ao Login'), false);
  await screen.codeInput().onChangeText('012345');
  assert.equal(screen.text().includes('Voltar ao Login'), false);
  await screen.press('Voltar ao código de verificação');
  assert.equal(screen.codeInput().value, '012345');
  await screen.press('E-mail errado? Alterar e-mail');
  assert.ok(screen.text().includes('Voltar ao Login'));
});

async function settings() {
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true,
    respond: request => request.options.method === 'GET'
      ? { body: { name: 'Test User', email: 'user@example.com', availabilityStatus: 'PRESENT', preferredTheme: 'DARK' } }
      : legacyResponse,
  });
  await screen.openProfile();
  await screen.press('Alterar');
  return screen;
}

test('current-email request and resend require manual typing', async () => {
  const screen = await settings();
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
  screen.codeInput().onChangeText('65432');
  finishCooldown(screen);
  await screen.press('Reenviar código para e-mail atual');
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
});

test('new-email resend uses the authenticated pending destination without reusing the consumed code', async () => {
  const screen = await settings();
  screen.codeInput().onChangeText('012345');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  await screen.press('Avançar para Etapa 2');
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
  screen.codeInput().onChangeText('65432');
  finishCooldown(screen);
  await screen.press('Reenviar código para novo e-mail');
  const request = screen.requests.at(-1);
  assert.ok(request.url.endsWith('/users/me/email-change/resend-new'));
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer test-session');
  assert.equal(request.body, undefined);
  assert.equal(screen.codeInput().value, '');
  assertGenericAlert(screen);
});
