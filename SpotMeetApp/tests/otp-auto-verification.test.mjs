import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScreen } from './helpers/screen-harness.mjs';

const profile = { name: 'Test User', email: 'user@example.com', id: 7, preferredTheme: 'DARK' };
const refused = { ok: false, status: 400, body: { message: 'Código incorreto ou expirado.' } };
const accepted = { body: { success: true, newEmail: 'new@example.com', token: 'new-test-session',
  role: 'USER', name: 'Test User', email: 'user@example.com', userId: 7, emailVerified: true } };
const flows = [
  { name: 'signup', mode: 'verify', button: 'Confirmar e Ativar Conta',
    path: '/auth/verify-email', property: 'code', resend: 'Reenviar código por E-mail', resendPath: '/auth/resend-verification' },
  { name: 'recovery', mode: 'otp', button: 'Validar Código',
    path: '/auth/verify-recovery-code', property: 'token', resend: 'Não recebeu? Reenviar código', resendPath: '/auth/forgot-password' },
  { name: 'current email', button: 'Avançar para Etapa 2',
    path: '/users/me/email-change/confirm', property: 'currentCode', resend: 'Reenviar código para e-mail atual', resendPath: '/users/me/email-change/request' },
  { name: 'new email', button: 'Confirmar e Atualizar',
    path: '/users/me/email-change/complete', property: 'newEmailCode', resend: 'Reenviar código para novo e-mail', resendPath: '/users/me/email-change/resend-new' },
];

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, resolve, reject };
}

async function setup(flow, verify = () => accepted, otherResponse) {
  const sessionUpdates = [];
  const screen = createScreen(flow.mode ? '../src/screens/AuthScreen.tsx' : '../src/screens/SettingsScreen.tsx',
    flow.mode ? { mode: flow.mode, email: 'USER@EXAMPLE.COM' } : {}, {
      effects: true, focus: true,
      auth: () => ({ token: 'test-session', role: 'USER', userId: 7,
        getSession: () => ({ token: 'test-session', version: 0 }),
        signIn: value => screen.sessions.push(value), signOut() {}, updateSession: value => sessionUpdates.push(value) }),
      respond: request => {
        if (request.options.method === 'GET') return { body: profile };
        if (request.url.endsWith(flow.path)) return verify(request);
        return otherResponse?.(request) ?? { body: { success: true } };
      },
    });
  if (!flow.mode) {
    await screen.openProfile();
    await screen.press('Alterar');
    screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
    if (flow.property === 'newEmailCode') await screen.codeInput().onChangeText('987654');
  }
  const verificationRequests = () => screen.requests.filter(request => request.url.endsWith(flow.path));
  return { screen, sessionUpdates, verificationRequests };
}

function finishCooldown(screen) {
  for (let seconds = 0; seconds < 60; seconds++) screen.tickTimers();
}

function assertSuccess(flow, screen, sessionUpdates) {
  if (flow.mode === 'verify') {
    assert.equal(screen.input('E-mail').value, '');
    assert.equal(screen.sessions.length, 1);
    assert.equal(screen.sessions[0].emailVerified, true);
    assert.equal(screen.navigationEvents.length, 1);
    assert.equal(screen.navigationEvents[0].method, 'reset');
    assert.equal(screen.navigationEvents[0].args[0].routes[0].name, 'Main');
  } else if (flow.mode === 'otp') {
    assert.equal(screen.input('Digite sua nova senha').value, '');
    assert.equal(screen.input('Repita a nova senha').value, '');
    assert.equal(screen.requests.some(request => request.url.endsWith('/auth/reset-password')), false);
  } else if (flow.property === 'currentCode') {
    assert.equal(screen.codeInput().value, '');
    assert.ok(screen.text().includes('new@example.com'));
    assert.equal(sessionUpdates.length, 0);
  } else {
    assert.equal(screen.modal().visible, false);
    assert.equal(screen.codeInput().value, '');
    assert.equal(sessionUpdates.length, 1);
    assert.equal(sessionUpdates[0].email, 'new@example.com');
    assert.equal(sessionUpdates[0].token, 'new-test-session');
  }
}

for (const flow of flows) {
  test(`${flow.name} shows an attempt pause without automatic retries or session changes`, async () => {
    const message = 'Muitas tentativas. Aguarde e tente novamente em alguns minutos.';
    const { screen, sessionUpdates, verificationRequests } = await setup(flow, () => ({ ok: false, status: 429,
      body: { success: false, error: 'TOO_MANY_ATTEMPTS', message, retryAfterSeconds: 900 } }));
    await screen.codeInput().onChangeText('012345');
    assert.ok(screen.inlineErrors().includes(message));
    await screen.codeInput().onChangeText('012345');
    assert.equal(verificationRequests().length, 1);
    assert.equal(screen.sessions.length, 0);
    assert.equal(sessionUpdates.length, 0);
    assert.equal(screen.requests.some(request => request.url.endsWith('/auth/reset-password')), false);
    if (flow.mode) assert.equal(screen.navigationCalls.length, 0);
    else assert.equal(screen.modal().visible, true);
  });

  test(`${flow.name} submits only on the sixth digit, preserving leading zeros`, async () => {
    const { screen, sessionUpdates, verificationRequests } = await setup(flow);
    for (const partial of ['', 'a', '０１２３４５', '0', '01', '012', '0123', '01234']) {
      await screen.codeInput().onChangeText(partial);
      assert.equal(verificationRequests().length, 0);
    }
    await screen.codeInput().onChangeText('012345');
    assert.equal(verificationRequests().length, 1);
    const request = verificationRequests()[0];
    assert.equal(request.body[flow.property], '012345');
    assert.equal(request.options.method, 'POST');
    if (flow.mode) assert.equal(request.body.email, 'user@example.com');
    else assert.equal(request.options.headers.Authorization, 'Bearer test-session');
    assertSuccess(flow, screen, sessionUpdates);
  });

  test(`${flow.name} verifies a pasted code once after filtering non-digits`, async () => {
    const { screen, verificationRequests } = await setup(flow, () => refused);
    await screen.codeInput().onChangeText('ab01 2-345678');
    assert.equal(verificationRequests().length, 1);
    assert.equal(verificationRequests()[0].body[flow.property], '012345');
    assert.equal(screen.codeInput().value, '012345');
    assert.deepEqual(screen.inlineErrors(), [refused.body.message]);
    await screen.codeInput().onChangeText('012345');
    assert.equal(verificationRequests().length, 1);
    assert.deepEqual(screen.inlineErrors(), [refused.body.message]);
  });

  test(`${flow.name} keeps errors inline, waits for an edit and keeps manual retry`, async () => {
    const { screen, verificationRequests } = await setup(flow, () => refused);
    const alertCount = screen.alerts.length;
    await screen.codeInput().onChangeText('123456');
    assert.deepEqual(screen.inlineErrors(), [refused.body.message]);
    assert.equal(screen.alerts.length, alertCount);
    finishCooldown(screen);
    for (let render = 0; render < 3; render++) screen.text();
    await screen.codeInput().onChangeText('123456');
    assert.equal(verificationRequests().length, 1);
    await screen.codeInput().onChangeText('12345');
    assert.deepEqual(screen.inlineErrors(), []);
    assert.equal(verificationRequests().length, 1);
    await screen.codeInput().onChangeText('123456');
    assert.equal(verificationRequests().length, 2);
    await screen.press(flow.button);
    assert.equal(verificationRequests().length, 3);
    assert.equal(verificationRequests().at(-1).body[flow.property], '123456');
  });

  test(`${flow.name} blocks duplicate taps, resends and edits before the loading render`, async () => {
    const waiting = deferred();
    let attempts = 0;
    const { screen, verificationRequests } = await setup(flow, () => ++attempts === 1 ? refused : waiting.promise);
    await screen.codeInput().onChangeText('123456');
    finishCooldown(screen);
    const manual = screen.button(flow.button);
    const resend = screen.button(flow.resend);
    const field = screen.codeInput();
    const destination = flow.property === 'currentCode' ? screen.input('novo.email@exemplo.com') : undefined;
    field.onChangeText('12345');
    const requestCount = screen.requests.length;
    const pending = screen.codeInput().onChangeText('123456');
    try {
      await manual.onPress();
      await resend.onPress();
      await field.onChangeText('654321');
      destination?.onChangeText('other@example.com');
      assert.equal(screen.requests.length, requestCount + 1);
      assert.equal(verificationRequests().length, 2);
      assert.equal(screen.codeInput().value, '123456');
      assert.equal(screen.codeInput().editable, false);
      if (destination) assert.equal(screen.input('novo.email@exemplo.com').value, 'new@example.com');
    } finally {
      waiting.resolve(refused);
      await pending;
    }
    assert.equal(screen.codeInput().editable, true);
  });

  test(`${flow.name} ignores a successful response and input callbacks after unmount`, async () => {
    const waiting = deferred();
    const { screen, sessionUpdates, verificationRequests } = await setup(flow, () => waiting.promise);
    const field = screen.codeInput();
    const alertCount = screen.alerts.length;
    const pending = field.onChangeText('123456');
    screen.unmount();
    waiting.resolve(accepted);
    await pending;
    await field.onChangeText('654321');
    assert.equal(verificationRequests().length, 1);
    assert.equal(screen.alerts.length, alertCount);
    assert.equal(screen.navigationEvents.length, 0);
    assert.equal(screen.sessions.length, 0);
    assert.equal(sessionUpdates.length, 0);
    assert.deepEqual(screen.inlineErrors(), []);
  });

  test(`${flow.name} unlocks after network failure and allows manual success`, async () => {
    let attempts = 0;
    const { screen, sessionUpdates, verificationRequests } = await setup(flow, () => {
      if (++attempts === 1) throw new Error('Falha de conexão.');
      return accepted;
    });
    await screen.codeInput().onChangeText('123456');
    const message = flow.mode ? 'Falha de conexão.' : flow.property === 'currentCode'
      ? 'Não foi possível confirmar o código do e-mail atual.' : 'Não foi possível concluir a alteração de e-mail.';
    assert.deepEqual(screen.inlineErrors(), [message]);
    assert.equal(screen.codeInput().editable, true);
    screen.text();
    assert.equal(verificationRequests().length, 1);
    await screen.press(flow.button);
    assert.equal(verificationRequests().length, 2);
    assertSuccess(flow, screen, sessionUpdates);
  });

  test(`${flow.name} clears a refused code on resend and blocks verification during resend`, async () => {
    const waiting = deferred();
    let resendPending = false;
    const { screen, verificationRequests } = await setup(flow, () => refused, request =>
      resendPending && request.url.endsWith(flow.resendPath) ? waiting.promise : undefined);
    await screen.codeInput().onChangeText('123456');
    finishCooldown(screen);
    const manual = screen.button(flow.button);
    const field = screen.codeInput();
    resendPending = true;
    const pending = screen.press(flow.resend);
    try {
      await field.onChangeText('654321');
      await manual.onPress();
      assert.equal(verificationRequests().length, 1);
      assert.equal(screen.codeInput().editable, false);
    } finally {
      waiting.resolve({ body: { success: true } });
      await pending;
    }
    assert.equal(screen.codeInput().value, '');
    assert.deepEqual(screen.inlineErrors(), []);
    await screen.codeInput().onChangeText('123456');
    assert.equal(verificationRequests().length, 2);
  });
}

test('current email waits until the entire new address is finished, without sending while typing', async () => {
  const flow = flows[2];
  const { screen, verificationRequests } = await setup(flow, () => refused);
  screen.input('novo.email@exemplo.com').onChangeText('');
  await screen.codeInput().onChangeText('012345');
  for (const address of ['new', 'new@example', 'new@example.co', 'New@Example.COM']) {
    screen.input('novo.email@exemplo.com').onChangeText(address);
    assert.equal(verificationRequests().length, 0);
  }
  await screen.input('novo.email@exemplo.com').onEndEditing();
  assert.equal(verificationRequests().length, 1);
  assert.equal(verificationRequests()[0].body.newEmail, 'new@example.com');
  assert.equal(verificationRequests()[0].body.currentCode, '012345');
  await screen.input('novo.email@exemplo.com').onEndEditing();
  assert.equal(verificationRequests().length, 1);
});

test('current email does not auto-verify for a malformed or unchanged new address', async () => {
  const flow = flows[2];
  const { screen, verificationRequests } = await setup(flow, () => refused);
  for (const address of ['', 'new@example', 'USER@EXAMPLE.COM']) {
    screen.input('novo.email@exemplo.com').onChangeText(address);
    screen.codeInput().onChangeText('01234');
    await screen.codeInput().onChangeText('012345');
    await screen.input('novo.email@exemplo.com').onEndEditing();
    assert.equal(verificationRequests().length, 0);
    await screen.press(flow.button);
    assert.equal(verificationRequests().length, 0);
  }
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  await screen.input('novo.email@exemplo.com').onEndEditing();
  assert.equal(verificationRequests().length, 1);
});

test('end of email editing and the manual button cannot send twice or close a busy modal', async () => {
  const waiting = deferred();
  const { screen, verificationRequests } = await setup(flows[2], () => waiting.promise);
  screen.input('novo.email@exemplo.com').onChangeText('');
  screen.codeInput().onChangeText('012345');
  screen.input('novo.email@exemplo.com').onChangeText('new@example.com');
  const manual = screen.button(flows[2].button);
  const close = screen.modal().onRequestClose;
  const pending = screen.input('novo.email@exemplo.com').onEndEditing();
  try {
    await manual.onPress();
    close();
    assert.equal(screen.modal().visible, true);
    assert.equal(verificationRequests().length, 1);
  } finally {
    waiting.resolve(refused);
    await pending;
  }
  close();
  assert.equal(screen.modal().visible, false);
  assert.equal(screen.codeInput().value, '');
  assert.equal(screen.input('novo.email@exemplo.com').value, '');
  assert.deepEqual(screen.inlineErrors(), []);
});

test('a dismissed email modal never sends a code automatically', async () => {
  const { screen, verificationRequests } = await setup(flows[2]);
  const field = screen.codeInput();
  const address = screen.input('novo.email@exemplo.com');
  field.onChangeText('01234');
  const finishEditing = screen.input('novo.email@exemplo.com').onEndEditing;
  screen.modal().onRequestClose();
  address.onChangeText('new@example.com');
  await field.onChangeText('012345');
  await finishEditing();
  assert.equal(verificationRequests().length, 0);
  assert.equal(screen.codeInput().value, '');
  assert.equal(screen.input('novo.email@exemplo.com').value, '');
});

test('callbacks from the first email step cannot restart it after automatic approval', async () => {
  const { screen, verificationRequests } = await setup(flows[2]);
  finishCooldown(screen);
  const field = screen.codeInput();
  const resend = screen.button(flows[2].resend);
  const address = screen.input('novo.email@exemplo.com');
  await field.onChangeText('012345');
  const requestCount = screen.requests.length;
  await field.onChangeText('654321');
  await resend.onPress();
  address.onChangeText('other@example.com');
  await address.onEndEditing();
  assert.equal(verificationRequests().length, 1);
  assert.equal(screen.requests.length, requestCount);
  assert.equal(screen.codeInput().value, '');
  assert.ok(screen.text().includes('new@example.com'));
});

test('callbacks from the new-email step cannot complete a change after returning to the first step', async () => {
  const { screen, verificationRequests } = await setup(flows[3], () => refused);
  await screen.codeInput().onChangeText('012345');
  finishCooldown(screen);
  const field = screen.codeInput();
  const manual = screen.button(flows[3].button);
  const resend = screen.button(flows[3].resend);
  await screen.press('Voltar');
  const requestCount = screen.requests.length;
  await field.onChangeText('654321');
  await manual.onPress();
  await resend.onPress();
  assert.equal(verificationRequests().length, 1);
  assert.equal(screen.requests.length, requestCount);
  assert.equal(screen.codeInput().value, '');
});

test('a late manual callback cannot consume the new-email code twice after completion', async () => {
  let attempts = 0;
  const { screen, verificationRequests } = await setup(flows[3], () => ++attempts === 1 ? refused : accepted);
  await screen.codeInput().onChangeText('012345');
  const manual = screen.button(flows[3].button);
  await manual.onPress();
  assert.equal(screen.modal().visible, false);
  await manual.onPress();
  assert.equal(verificationRequests().length, 2);
});

test('recovery returning from the password step does not automatically repeat verification', async () => {
  const { screen, verificationRequests } = await setup(flows[1]);
  await screen.input(flows[1].input).onChangeText('012345');
  await screen.press('Voltar ao código de verificação');
  assert.equal(screen.input(flows[1].input).value, '012345');
  finishCooldown(screen);
  assert.equal(verificationRequests().length, 1);
  assert.equal(screen.requests.some(request => request.url.endsWith('/auth/reset-password')), false);
  await screen.press(flows[1].button);
  assert.equal(verificationRequests().length, 2);
});

for (const flow of flows.slice(0, 2)) {
  test(`${flow.name} a late attempt cannot release the lock of a newer form`, async () => {
    const first = deferred();
    const second = deferred();
    let attempts = 0;
    const { screen, verificationRequests } = await setup(flow, () => ++attempts === 1 ? first.promise : second.promise);
    const oldPending = screen.codeInput().onChangeText('012345');
    screen.updateParams({ mode: flow.mode, email: 'another@example.com' });
    const field = screen.codeInput();
    const manual = screen.button(flow.button);
    const newPending = field.onChangeText('654321');
    try {
      first.resolve(refused);
      await oldPending;
      await manual.onPress();
      await field.onChangeText('123456');
      assert.equal(verificationRequests().length, 2);
      assert.equal(screen.codeInput().value, '654321');
      assert.equal(screen.codeInput().editable, false);
      assert.deepEqual(screen.inlineErrors(), []);
    } finally {
      second.resolve(refused);
      await newPending;
    }
    assert.equal(screen.codeInput().editable, true);
    assert.deepEqual(screen.inlineErrors(), [refused.body.message]);
  });
}

test('signup and recovery with invalid email never send automatically', async () => {
  for (const flow of flows.slice(0, 2)) {
    const screen = createScreen('../src/screens/AuthScreen.tsx', { mode: flow.mode, email: 'user@example' }, { effects: true });
    await screen.codeInput().onChangeText('012345');
    assert.equal(screen.requests.length, 0);
    await screen.press(flow.button);
    assert.equal(screen.requests.length, 0);
    assert.ok(screen.inlineErrors().some(message => message.includes('e-mail')));
  }
});

test('the recovery email cannot change while its code is being requested', async () => {
  const waiting = deferred();
  const screen = createScreen('../src/screens/AuthScreen.tsx', {
    mode: 'forgot', email: 'user@example.com',
  }, { effects: true, respond: request => request.url.endsWith('/forgot-password') ? waiting.promise : accepted });
  const address = screen.input('seu.email@exemplo.com');
  const pending = screen.press('Enviar Código por E-mail');
  try {
    address.onChangeText('another@example.com');
    assert.equal(screen.input('seu.email@exemplo.com').value, 'user@example.com');
    assert.equal(screen.input('seu.email@exemplo.com').editable, false);
  } finally {
    waiting.resolve({ body: { success: true } });
    await pending;
  }
  await screen.codeInput().onChangeText('012345');
  assert.equal(screen.requests.length, 2);
  assert.equal(screen.requests[1].body.email, 'user@example.com');
});
