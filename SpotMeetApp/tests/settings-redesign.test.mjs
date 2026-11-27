import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';
import { createAuth } from './helpers/auth-harness.mjs';

const account = { token: 'test-session', role: 'USER', userId: 1, name: 'Test User', email: 'user@example.com', emailVerified: true };
const profile = { id: 1, name: account.name, email: account.email, bio: 'Saved biography', availabilityStatus: 'PRESENT', preferredTheme: 'DARK' };
const deferred = () => { let resolve; const promise = new Promise(accept => { resolve = accept; }); return { promise, resolve }; };
async function settle(screen) { for (let i = 0; i < 12; i++) { await Promise.resolve(); screen.text(); } }

async function setup(respond, options = {}) {
  const auth = createAuth(account);
  const updates = [];
  const themes = [];
  const theme = { theme: 'DARK', colors: { isDark: true },
    setTheme(value, persist) { themes.push({ value, persist }); theme.theme = value; } };
  const screen = createScreen('../src/screens/SettingsScreen.tsx', {}, {
    effects: true, focus: true, theme,
    auth: () => ({ ...auth.value(), updateSession(value) { updates.push({ ...value }); return auth.value().updateSession(value); } }),
    respond: request => options.read?.(request) ?? (request.options.method === 'GET'
      ? { body: profile } : respond?.(request) ?? { body: { ...profile, ...request.body } }),
  });
  if (options.failedLoad) await settle(screen);
  else if (options.menu) await screen.waitForMenu();
  else await screen.openProfile();
  return { screen, auth, updates, themes, confirmations: screen.confirmations };
}

async function passwords(screen) {
  await screen.openSection('Segurança');
  screen.input('Digite sua senha atual').onChangeText('Example1');
  screen.input('Digite a nova senha').onChangeText('Another2');
  screen.input('Repita a nova senha').onChangeText('Another2');
}

test('Ajustes opens each section from the menu and shows one form at a time', async () => {
  const { screen } = await setup();
  assert.equal(screen.input('Digite seu nome completo').value, account.name);
  assert.throws(() => screen.input('Digite sua senha atual'), /Missing input/);
  await screen.openSection('Segurança');
  assert.throws(() => screen.input('Digite seu nome completo'), /Missing input/);
  assert.ok(screen.text().includes('Bloqueio biométrico'));
  assert.ok(screen.text().includes('Desligado'));
  await screen.press('Voltar a Ajustes');
  assert.throws(() => screen.input('Digite sua senha atual'), /Missing input/);
  assert.ok(screen.text().includes('STATUS DE PRESENÇA'));
  assert.equal(screen.button('Status Presente').accessibilityState.checked, true);
  assert.equal(screen.requests.length, 1);
});

test('leaving the profile with a draft asks first, and discarding restores the saved values', async () => {
  const { screen, confirmations } = await setup();
  screen.input('Digite seu nome completo').onChangeText('Draft User');
  screen.input('Conte um pouco sobre você').onChangeText('Draft biography');
  await screen.press('Voltar a Ajustes');
  assert.equal(confirmations.length, 1);
  assert.equal(confirmations[0].title, 'Alterações não salvas');
  assert.equal(screen.input('Digite seu nome completo').value, 'Draft User');
  confirmations[0].onExtra();
  await screen.openProfile();
  assert.equal(screen.input('Digite seu nome completo').value, account.name);
  assert.equal(screen.input('Conte um pouco sobre você').value, profile.bio);
  assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 0);
});

test('leaving Segurança clears password values and visibility', async () => {
  const { screen } = await setup();
  await passwords(screen);
  await screen.pressIcon('eye');
  await screen.press('Voltar a Ajustes');
  await screen.openSection('Segurança');
  assert.equal(screen.input('Digite sua senha atual').value, '');
  assert.equal(screen.input('Digite a nova senha').value, '');
  assert.equal(screen.input('Repita a nova senha').value, '');
  assert.equal(screen.input('Digite sua senha atual').secureTextEntry, true);
  assert.equal(screen.input('Digite a nova senha').secureTextEntry, true);
});

test('profile save uses only normalized name and biography and publishes only the saved name', async () => {
  const { screen, updates } = await setup();
  screen.input('Digite seu nome completo').onChangeText('  Saved User  ');
  screen.input('Conte um pouco sobre você').onChangeText('  About me  ');
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.deepEqual(screen.requests.at(-1).body, { name: 'Saved User', bio: 'About me' });
  assert.deepEqual(updates, [{ name: 'Saved User' }]);
  assert.equal(screen.input('Digite seu nome completo').value, 'Saved User');
});

test('tapping a status on the menu saves it at once with the saved theme and publishes nothing to the session', async () => {
  const { screen, auth, updates } = await setup(undefined, { menu: true });
  await screen.press('Status Ausente');
  await settle(screen);
  assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 1);
  assert.deepEqual(screen.requests.at(-1).body, { availabilityStatus: 'AWAY', preferredTheme: 'DARK' });
  assert.equal(screen.button('Status Ausente').accessibilityState.checked, true);
  assert.equal(screen.button('Status Presente').accessibilityState.checked, false);
  assert.deepEqual(updates, []);
  assert.equal(auth.value().name, account.name);
});

test('a theme chosen in the profile is previewed and saved with the profile', async () => {
  const { screen, themes } = await setup();
  await screen.press('Tema claro');
  assert.deepEqual(themes.at(-1), { value: 'LIGHT', persist: false });
  assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 0);
  screen.input('Digite seu nome completo').onChangeText('Changed User');
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.deepEqual(screen.requests.at(-1).body, { name: 'Changed User', bio: profile.bio, preferredTheme: 'LIGHT' });
  assert.equal(themes.at(-1).value, 'LIGHT');
});

test('a failed profile save keeps the theme preview and leaving reverts to the last saved theme', async () => {
  const { screen, themes } = await setup(() => ({ ok: false, status: 500, body: { message: 'Private SQL error' } }));
  await screen.press('Tema claro');
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.equal(themes.at(-1).value, 'LIGHT');
  assert.ok(!screen.text().includes('Private SQL'));
  screen.blur();
  assert.equal(themes.at(-1).value, 'DARK');
  assert.ok(themes.every(call => call.persist === false));
});

test('leaving after a successful profile save keeps that saved theme', async () => {
  const { screen, themes } = await setup();
  await screen.press('Tema claro');
  await screen.press('Salvar Alterações');
  await settle(screen);
  screen.blur();
  assert.equal(themes.at(-1).value, 'LIGHT');
});

test('rapid theme taps limit full theme updates and keep the final choice', async () => {
  const { screen, themes } = await setup();
  themes.length = 0;
  const light = screen.button('Tema claro').onPress;
  const dark = screen.button('Tema escuro').onPress;
  for (let i = 0; i < 100; i++) (i % 2 === 0 ? light : dark)();
  screen.advanceTime(150);
  assert.ok(themes.length <= 2, 'A rapid burst must not repaint the entire app for every tap');
  assert.equal(themes.at(-1).value, 'DARK');
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.equal(screen.requests.at(-1).body.preferredTheme, undefined, 'The saved theme did not change');
  screen.advanceTime(150);
  await screen.press('Tema claro');
  assert.equal(themes.at(-1).value, 'LIGHT');
});

test('a queued theme preview cannot run after leaving Settings', async () => {
  const { screen, themes } = await setup();
  await screen.press('Tema claro');
  await screen.press('Tema escuro');
  await screen.press('Tema claro');
  screen.blur();
  const count = themes.length;
  screen.advanceTime(150);
  assert.equal(themes.length, count);
  assert.equal(themes.at(-1).value, 'DARK');
});

test('saving during a burst uses the latest theme and cancels the queued preview', async () => {
  const { screen, themes } = await setup();
  await screen.press('Tema claro');
  await screen.press('Tema escuro');
  const save = screen.button('Salvar Alterações').onPress;
  screen.button('Tema claro').onPress();
  await save();
  assert.equal(screen.requests.at(-1).body.preferredTheme, 'LIGHT');
  const count = themes.length;
  screen.advanceTime(150);
  assert.equal(themes.length, count);
  assert.equal(themes.at(-1).value, 'LIGHT');
});

test('unmount removes a queued theme change', async () => {
  const { screen, themes } = await setup();
  await screen.press('Tema claro');
  await screen.press('Tema escuro');
  screen.unmount();
  const count = themes.length;
  screen.advanceTime(150);
  assert.equal(themes.length, count);
});

for (const section of ['profile', 'status', 'password']) {
  test(`double submit in ${section} sends one update before the next render`, async () => {
    const waiting = deferred();
    const { screen } = await setup(() => waiting.promise, { menu: section !== 'profile' });
    if (section === 'password') await passwords(screen);
    const label = section === 'profile' ? 'Salvar Alterações' : section === 'status' ? 'Status Ausente' : 'Alterar Senha';
    const action = screen.button(label).onPress;
    const first = action();
    const second = action();
    await settle(screen);
    assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 1);
    waiting.resolve({ ok: false, status: 400, body: { message: 'Operação recusada.' } });
    await Promise.all([first, second]);
  });
}

test('profile backend field errors remain inline and do not render unknown fields or internal 500 messages', async () => {
  let status = 400;
  const { screen } = await setup(() => ({ ok: false, status, body: {
    message: 'Private implementation detail', errors: { name: 'Nome recusado pelo servidor.', role: 'Private role failure' },
  } }));
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.equal(screen.input('Digite seu nome completo').accessibilityHint, 'Nome recusado pelo servidor.');
  assert.ok(!screen.text().includes('Private role'));
  assert.ok(!screen.text().includes('Private implementation'));
  status = 500;
  screen.input('Digite seu nome completo').onChangeText('Another User');
  await screen.press('Salvar Alterações');
  await settle(screen);
  assert.ok(!screen.text().includes('Nome recusado'));
  assert.ok(!screen.text().includes('Private'));
});

test('a failed profile read blocks editing until retry succeeds', async () => {
  let failed = true;
  const { screen } = await setup(undefined, { failedLoad: true, read: request => request.options.method === 'GET'
    ? failed ? { ok: false, status: 503, body: { message: 'Internal DB error' } } : { body: profile }
    : undefined });
  assert.ok(screen.text().includes('Tentar novamente'));
  assert.throws(() => screen.input('Digite seu nome completo'), /Missing input/);
  assert.ok(!screen.text().includes('Internal DB'));
  failed = false;
  await screen.press('Tentar novamente');
  assert.equal((await screen.openProfile()).value, account.name);
});

test('a profile response for a different account cannot be displayed or published', async () => {
  const { screen, updates } = await setup(undefined, { failedLoad: true,
    read: () => ({ body: { ...profile, id: 2, name: 'Other Account' } }) });
  assert.ok(screen.text().includes('Não foi possível confirmar'));
  assert.ok(!screen.text().includes('Other Account'));
  assert.deepEqual(updates, []);
});

test('editing longer than the previous refresh interval never reloads the profile or restores saved fields', async () => {
  const { screen } = await setup();
  screen.input('Digite seu nome completo').onChangeText('Unsaved User');
  await screen.press('Tema claro');
  for (let seconds = 0; seconds < 30; seconds++) screen.tickTimers();
  assert.equal(screen.activeTimers(), 0);
  assert.equal(screen.requests.length, 1);
  assert.equal(screen.input('Digite seu nome completo').value, 'Unsaved User');
});

for (const address of ['teste@gmail', ' USER@EXAMPLE.COM ']) {
  test(`email change refuses malformed or unchanged address: ${address}`, async () => {
    const { screen } = await setup(() => ({ body: { success: true } }));
    await screen.press('Alterar');
    screen.input('novo.email@exemplo.com').onChangeText(address);
    await screen.codeInput().onChangeText('012345');
    await screen.press('Avançar para Etapa 2');
    assert.equal(screen.requests.some(request => request.url.endsWith('/email-change/confirm')), false);
    assert.ok(screen.input('novo.email@exemplo.com').accessibilityHint);
  });
}

test('email completion publishes only the token/address and preserves an unsaved name across the JWT refresh', async () => {
  let saved = { ...profile };
  const { screen, auth, updates } = await setup(request => {
    if (request.url.endsWith('/complete')) {
      saved.email = 'new@example.com';
      return { body: { success: true, newEmail: saved.email, token: 'updated-test-session', role: 'SYSADMIN', name: 'Unexpected Name' } };
    }
    return { body: { success: true } };
  }, { read: request => request.options.method === 'GET' ? { body: saved } : undefined });
  screen.input('Digite seu nome completo').onChangeText('Unsaved User');
  await screen.press('Alterar');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  await screen.codeInput().onChangeText('012345');
  await screen.codeInput().onChangeText('654321');
  assert.equal(auth.value().name, account.name);
  assert.equal(auth.value().role, 'USER');
  assert.equal(auth.value().email, 'new@example.com');
  assert.deepEqual(updates, [{ token: 'updated-test-session', email: 'new@example.com' }]);
  screen.refocus();
  await screen.openProfile();
  assert.equal(screen.input('Digite seu nome completo').value, 'Unsaved User');
});

test('a malformed email completion cannot replace the JWT or report success', async () => {
  const { screen, auth, updates } = await setup(request => ({ body: request.url.endsWith('/complete')
    ? { success: true, newEmail: 'new@example.com', token: 42 } : { success: true } }));
  await screen.press('Alterar');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  await screen.codeInput().onChangeText('012345');
  await screen.codeInput().onChangeText('654321');
  assert.equal(auth.value().token, account.token);
  assert.equal(auth.value().email, account.email);
  assert.deepEqual(updates, []);
  assert.equal(screen.modal().visible, true);
  assert.ok(screen.inlineErrors().some(message => message.includes('confirmar a alteração')));
});

test('a malformed password success cannot end the current session', async () => {
  const { screen, auth } = await setup(() => ({ body: { success: false } }));
  await passwords(screen);
  await screen.press('Alterar Senha');
  assert.equal(auth.value().token, account.token);
  assert.equal(screen.navigationEvents.length, 0);
  assert.ok(screen.inlineErrors().some(message => message.includes('confirmar a alteração')));
});

test('an incorrect current password from the backend appears below its field', async () => {
  const { screen, auth } = await setup(() => ({ ok: false, status: 400, body: { message: 'A senha atual está incorreta.' } }));
  await passwords(screen);
  await screen.press('Alterar Senha');
  assert.equal(screen.input('Digite sua senha atual').accessibilityHint, 'A senha atual está incorreta.');
  assert.equal(auth.value().token, account.token);
  assert.equal(screen.navigationEvents.length, 0);
});

test('a password attempt pause keeps the session and does not report a saved password', async () => {
  const message = 'Muitas tentativas. Aguarde e tente novamente em alguns minutos.';
  const { screen, auth } = await setup(() => ({ ok: false, status: 429,
    body: { success: false, error: 'TOO_MANY_ATTEMPTS', message, retryAfterSeconds: 900 } }));
  await passwords(screen);
  await screen.press('Alterar Senha');
  assert.ok(screen.text().includes(message));
  assert.equal(auth.value().token, account.token);
  assert.equal(screen.navigationEvents.length, 0);
  assert.equal(screen.requests.filter(request => request.options.method === 'PUT').length, 1);
});
