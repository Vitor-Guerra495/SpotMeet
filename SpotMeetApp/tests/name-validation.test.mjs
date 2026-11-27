import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createScreen, loadModule } from './helpers/screen-harness.mjs';

const validators = loadModule('../src/utils/validators.ts');
const cases = JSON.parse(readFileSync(
  new URL('../../backend/src/test/resources/name-validation-cases.json', import.meta.url), 'utf8',
));

for (const nameCase of cases) {
  test(`name rule: ${nameCase.label}`, () => {
    assert.equal(validators.normalizeName(nameCase.input), nameCase.normalized);
    assert.equal(validators.isValidName(nameCase.input), nameCase.valid);
  });

  test(`registration: ${nameCase.label}`, async () => {
    const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: 'register' });
    screen.input('Nome completo').onChangeText(nameCase.input);
    screen.input('E-mail').onChangeText('user@example.com');
    screen.input('Senha').onChangeText('Example1');
    screen.input('Repita a senha').onChangeText('Example1');
    await screen.press('Criar Conta');
    assert.equal(screen.requests.length, nameCase.valid ? 1 : 0);
    if (nameCase.valid) {
      assert.equal(screen.requests[0].body.name, nameCase.normalized);
    } else {
      assert.ok(screen.input('Nome completo').accessibilityHint);
    }
  });

  test(`profile: ${nameCase.label}`, async () => {
    const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
      focus: true,
      respond(request) {
        return { body: {
          id: 1, name: request.options.method === 'GET' ? 'Existing User' : request.body.name,
          email: 'user@example.com', availabilityStatus: 'PRESENT', preferredTheme: 'DARK',
        } };
      },
    });
    (await screen.openProfile()).onChangeText(nameCase.input);
    await screen.press('Salvar Alterações');
    const updates = screen.requests.filter(request => request.options.method === 'PUT');
    assert.equal(updates.length, nameCase.valid ? 1 : 0);
    if (nameCase.valid) {
      assert.equal(updates[0].body.name, nameCase.normalized);
    } else {
      assert.ok(screen.input('Digite seu nome completo').accessibilityHint);
    }
  });
}
