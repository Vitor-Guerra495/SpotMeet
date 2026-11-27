import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen, loadModule } from './helpers/screen-harness.mjs';

const auth = (params = {}, options = {}) => createScreen('../src/screens/AuthScreen.tsx', params, { effects: true, ...options });
const layout = loadModule('../src/utils/authLayout.ts');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

for (const [height, top, bottom, compact] of [
  [592, 24, 24, true], [640, 24, 24, true], [667, 20, 0, true],
  [844, 54, 34, false], [900, 24, 24, false],
]) {
  test(`layout chooses a compact header for height ${height} and real insets`, () => {
    assert.equal(layout.getAuthLayoutMetrics(height, top, bottom).compact, compact);
  });
}
test('larger system text uses the compact header', () => {
  assert.equal(layout.getAuthLayoutMetrics(844, 54, 34, 1.4).compact, true);
});
for (const [mode, keyboard, content, viewport, expected] of [
  ['login', false, 600, 600, false], ['login', false, 602, 600, false],
  ['login', false, 640, 600, true], ['login', true, 600, 600, true],
  ['flow', false, 600, 600, true], ['login', false, 0, 0, false],
]) {
  test(`scroll behavior: ${mode}, keyboard=${keyboard}, content=${content}, viewport=${viewport}`, () => {
    assert.equal(layout.shouldScrollAuth(mode, keyboard, content, viewport), expected);
  });
}

test('required login fields show inline errors without requesting the API', async () => {
  const screen = auth();
  await screen.press('Entrar no SpotMeet');
  assert.equal(screen.requests.length, 0);
  assert.equal(screen.inlineErrors().length, 2);
  assert.ok(screen.text().includes('E-mail *'));
  assert.ok(screen.text().includes('Senha *'));
  assert.equal(screen.alerts.length, 0);
});
test('React Hook Form validates e-mail on blur and opening the sign-up keeps the typed e-mail without the error', async () => {
  const screen = auth();
  screen.input('E-mail').onChangeText('teste@gmail');
  await screen.input('E-mail').onBlur();
  assert.ok(screen.input('E-mail').accessibilityHint.includes('válido'));
  await screen.press('Não tem uma conta? Cadastre-se');
  assert.equal(screen.input('E-mail').value, 'teste@gmail');
  assert.deepEqual(screen.inlineErrors(), []);
});
test('login failure is generic even if the server returns an account-specific message', async () => {
  const screen = auth({}, { respond: () => ({ ok: false, status: 401, body: { message: 'Conta encontrada, senha incorreta' } }) });
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');
  assert.deepEqual(screen.inlineErrors(), ['E-mail ou senha incorretos.']);
  assert.equal(screen.sessions.length, 0);
});
test('malformed successful login response cannot open an authenticated route', async () => {
  const screen = auth({}, { respond: () => ({ body: { success: true } }) });
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationCalls.length, 0);
  assert.ok(screen.inlineErrors().some(message => message.includes('confirmar o acesso')));
});
test('server field errors stay below their fields and 500 does not expose internal messages', async () => {
  const screen = auth({ mode: 'register' }, {
    respond: () => ({ ok: false, status: 400, body: { errors: { name: 'Nome recusado pelo servidor.' } } }),
  });
  screen.input('Nome completo').onChangeText('Test User');
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  screen.input('Repita a senha').onChangeText('Example1');
  await screen.press('Criar Conta');
  assert.equal(screen.input('Nome completo').accessibilityHint, 'Nome recusado pelo servidor.');
  assert.ok(!screen.text().includes('"errors"'));
  const failure = auth({}, { respond: () => ({ ok: false, status: 500, body: { message: 'SQL private error' } }) });
  failure.input('E-mail').onChangeText('user@example.com');
  failure.input('Senha').onChangeText('Example1');
  await failure.press('Entrar no SpotMeet');
  assert.ok(!failure.text().includes('SQL private'));
});
test('the login shows the password rule under the password field', () => {
  const text = auth().text();
  const rule = 'A senha tem pelo menos 6 caracteres, com letra maiúscula, letra minúscula e número.';
  assert.ok(text.includes(rule));
  assert.ok(text.indexOf('Senha *') < text.indexOf(rule) && text.indexOf(rule) < text.indexOf('Esqueci minha senha'));
});
test('login password is hidden by default and leaving resets its visibility', async () => {
  const screen = auth();
  assert.equal(screen.input('Senha').secureTextEntry, true);
  await screen.pressIcon('eye');
  assert.equal(screen.input('Senha').secureTextEntry, false);
  await screen.press('Não tem uma conta? Cadastre-se');
  assert.equal(screen.input('Senha').secureTextEntry, true);
});

test('a paused login shows the server message without opening a session or retrying', async () => {
  const message = 'Muitas tentativas. Aguarde e tente novamente em alguns minutos.';
  const screen = auth({}, { respond: () => ({ ok: false, status: 429,
    body: { success: false, error: 'TOO_MANY_ATTEMPTS', message, retryAfterSeconds: 900 } }) });
  screen.input('E-mail').onChangeText('user@example.com');
  screen.input('Senha').onChangeText('Example1');
  await screen.press('Entrar no SpotMeet');
  assert.ok(screen.text().includes(message));
  assert.equal(screen.sessions.length, 0);
  assert.equal(screen.navigationCalls.length, 0);
  assert.equal(screen.requests.length, 1);
});

for (const body of ['temporariamente pendente', { error: 'EMAIL_NOT_VERIFIED' }, null]) {
  test(`a paused login with an unexpected body does not open verification: ${JSON.stringify(body)}`, async () => {
    const screen = auth({}, { respond: () => ({ ok: false, status: 429, body }) });
    screen.input('E-mail').onChangeText('user@example.com');
    screen.input('Senha').onChangeText('Example1');
    await screen.press('Entrar no SpotMeet');
    assert.ok(screen.text().includes('Muitas tentativas.'));
    assert.equal(screen.sessions.length, 0);
    assert.equal(screen.navigationCalls.length, 0);
    assert.equal(screen.input('Senha').value, 'Example1');
  });
}
test('Google sign-in that is not available shows the reason and opens no session', async () => {
  const screen = auth();
  assert.equal(screen.button('Continuar com Google').disabled, false);
  await screen.press('Continuar com Google');
  assert.ok(screen.text().includes('O login com Google está disponível apenas no aplicativo Android.'));
  assert.equal(screen.requests.length, 0);
  assert.equal(screen.sessions.length, 0);
});
for (const mode of ['login', 'register']) {
  test(`double submit in ${mode} makes a single request before the next render`, async () => {
    const response = deferred();
    const screen = auth({ mode }, { respond: () => response.promise });
    if (mode === 'register') screen.input('Nome completo').onChangeText('Test User');
    screen.input('E-mail').onChangeText('user@example.com');
    screen.input('Senha').onChangeText('Example1');
    if (mode === 'register') screen.input('Repita a senha').onChangeText('Example1');
    const action = screen.button(mode === 'login' ? 'Entrar no SpotMeet' : 'Criar Conta').onPress;
    const first = action();
    const second = action();
    assert.equal(screen.requests.length, 1);
    response.resolve({ ok: false, status: 401, body: { message: 'Erro' } });
    await Promise.all([first, second]);
  });
}
test('late password reset response is discarded after returning to the code', async () => {
  const response = deferred();
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, {
    respond: request => request.url.endsWith('/reset-password') ? response.promise : { body: { success: true } },
  });
  await screen.press('Enviar Código por E-mail');
  await screen.codeInput().onChangeText('012345');
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.input('Repita a nova senha').onChangeText('Example1');
  const pending = screen.press('Atualizar Senha');
  const before = screen.alerts.length;
  await screen.press('Voltar ao código de verificação');
  assert.equal(screen.codeInput().value, '012345');
  response.resolve({ body: { success: true } });
  await pending;
  assert.equal(screen.alerts.length, before);
  assert.ok(screen.text().includes('Validar Código'));
});
test('mismatched reset passwords show an error on confirmation without an API call', async () => {
  const screen = auth({ mode: 'forgot', email: 'user@example.com' }, { respond: () => ({ body: { success: true } }) });
  await screen.press('Enviar Código por E-mail');
  await screen.codeInput().onChangeText('012345');
  screen.input('Digite sua nova senha').onChangeText('Example1');
  screen.input('Repita a nova senha').onChangeText('Different1');
  const before = screen.requests.length;
  await screen.press('Atualizar Senha');
  assert.equal(screen.requests.length, before);
  assert.ok(screen.input('Repita a nova senha').accessibilityHint.includes('não coincide'));
});
for (const [authenticated, dark, expected] of [[false, false, 'light'], [false, true, 'light'], [true, false, 'dark'], [true, true, 'light']]) {
  test(`status bar: authenticated=${authenticated}, dark=${dark}`, () => {
    const { default: Status } = loadModule('../src/components/ui/AppStatusBar.tsx', {
      react: { createElement: (type, props) => ({ type, props }) },
      'expo-status-bar': { StatusBar: 'StatusBar' },
      '../../context/AuthContext': { useAuth: () => ({ isAuthenticated: authenticated }) },
      '../../context/ThemeContext': { useTheme: () => ({ colors: { isDark: dark } }) },
    });
    assert.equal(Status().props.style, expected);
  });
}
