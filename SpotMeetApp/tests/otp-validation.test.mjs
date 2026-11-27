import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createScreen } from './helpers/screen-harness.mjs';

function loadModule(path, dependencies = {}, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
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

const validators = loadModule('../src/utils/validators.ts');
const cases = JSON.parse(readFileSync(
  new URL('../../backend/src/test/resources/otp-validation-cases.json', import.meta.url), 'utf8',
));

for (const otpCase of cases) {
  test(otpCase.label, () => {
    assert.equal(validators.normalizeOtp(otpCase.input), otpCase.normalized);
    assert.equal(validators.isValidOtp(otpCase.input), otpCase.valid);
  });
}

test('uses the same OTP expression as the backend', () => {
  const javaSource = readFileSync(new URL(
    '../../backend/src/main/java/com/spotmeet/backend/dto/ValidationPatterns.java', import.meta.url,
  ), 'utf8');
  const match = javaSource.match(/OTP\s*=\s*(".*");/);
  assert.ok(match);
  assert.equal(validators.OTP_REGEX.source, JSON.parse(match[1]));
});

async function settings() {
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true,
    respond: request => request.options.method === 'GET'
      ? { body: { name: 'Test User', email: 'user@example.com', preferredTheme: 'DARK', availabilityStatus: 'PRESENT' } }
      : { body: { success: true } },
  });
  await screen.openProfile();
  await screen.press('Alterar');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  screen.requests.length = 0;
  return screen;
}

async function checkCodeInput(screen, button, path, property) {
  const field = screen.codeInput();
  assert.equal(field.maxLength, 6);
  assert.equal(field.keyboardType, 'number-pad');
  field.onChangeText('ab01 2-34');
  assert.equal(screen.codeInput().value, '01234');
  assert.equal(screen.requests.length, 0, 'Incomplete codes must not submit automatically');

  screen.codeInput().onChangeText('12a45');
  assert.equal(screen.codeInput().value, '1245');
  await screen.press(button);
  assert.equal(screen.requests.length, 0, 'Incomplete codes must not reach the API');
  assert.ok(screen.inlineErrors().length > 0);

  await screen.codeInput().onChangeText('ab01 2-345678');
  assert.equal(screen.requests.length, 1);
  assert.ok(screen.requests[0].url.endsWith(path));
  assert.equal(screen.requests[0].body[property], '012345');
}

test('registration verification filters input and blocks incomplete codes', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'verify', email: 'user@example.com' });
  await checkCodeInput(screen, 'Confirmar e Ativar Conta', '/auth/verify-email', 'code');
});

test('recovery verification filters input and blocks incomplete codes', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'otp', email: 'user@example.com' });
  await checkCodeInput(screen, 'Validar Código', '/auth/verify-recovery-code', 'token');
});

test('current email confirmation filters input and blocks incomplete codes', async () => {
  const screen = await settings();
  await checkCodeInput(screen, 'Avançar para Etapa 2', '/users/me/email-change/confirm', 'currentCode');
});

test('new email confirmation filters input and blocks incomplete codes', async () => {
  const screen = await settings();
  await screen.codeInput().onChangeText('123456');
  screen.requests.length = 0;
  await checkCodeInput(screen, 'Confirmar e Atualizar', '/users/me/email-change/complete', 'newEmailCode');
});

test('password reset blocks an incomplete recovery code', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', {
    mode: 'otp', email: 'user@example.com',
  });
  await screen.codeInput().onChangeText('012345');
  await screen.press('Voltar ao código de verificação');
  screen.codeInput().onChangeText('12345');
  await screen.press('Validar Código');
  assert.equal(screen.requests.length, 1);
  assert.ok(screen.inlineErrors().length > 0);
});

test('password reset requires a code even when opened through route params', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', {
    mode: 'reset', email: 'user@example.com', token: '012345',
  });
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.input('Repita a nova senha').onChangeText('Example1');
  await screen.press('Atualizar Senha');
  assert.equal(screen.requests.length, 0);
  assert.ok(screen.inlineErrors().length > 0);
});

test('password reset preserves the leading zero of the verified code', async () => {
  const screen = createScreen('../src/screens/AuthScreen.tsx', {
    mode: 'otp', email: 'user@example.com',
  });
  await screen.codeInput().onChangeText('012345');
  screen.requests.length = 0;
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.input('Repita a nova senha').onChangeText('Example1');
  await screen.press('Atualizar Senha');
  assert.equal(screen.requests.length, 1);
  assert.ok(screen.requests[0].url.endsWith('/auth/reset-password'));
  assert.equal(screen.requests[0].body.token, '012345');
});
