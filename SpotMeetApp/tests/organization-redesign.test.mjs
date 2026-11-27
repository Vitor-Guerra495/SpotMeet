import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveHarness, response, deferred } from './helpers/live-sync-harness.mjs';
import { loadModule } from './helpers/screen-harness.mjs';

const path = '../src/screens/OrganizationScreen.tsx';
const forms = loadModule('../src/utils/organizationForms.ts');
const org = (id = 1, myRole = 'ORG_OWNER') => ({ id, myRole, name: id === 1 ? 'Centro Acadêmico Minerva' : 'Diretório Alfa', accessKey: id === 1 ? '#Minerva' : '#Alfa', ownerId: 1, ownerName: 'Ana Costa', approved: true, status: 'APPROVED' });
const members = [{ userId: 1, name: 'Ana Costa', email: 'ana@example.com', role: 'ORG_OWNER' }, { userId: 2, name: 'Pedro Rocha', email: 'pedro@example.com', role: 'MEMBER' }];
const committees = [{ id: 10, name: 'Comissão de Eventos 2', description: 'Organiza eventos.', totalActiveMembers: 2, totalPending: 0 }];
const invitation = { id: 30, organizationId: 2, organizationName: 'Diretório Alfa', invitedByName: 'Ana Costa', expiresAt: '2030-01-01T12:00:00Z' };
function fixture(request, organizations = [org()]) {
  if (request.options.method && request.options.method !== 'GET') return response({ success: true }, 201);
  if (request.url.endsWith('/organizations/mine')) return response(organizations);
  if (request.url.endsWith('/members')) return response(members);
  if (/\/members\/\d+\/committees$/.test(request.url)) return response([{ committeeId: 10, committeeName: committees[0].name, linked: false, membershipStatus: null }]);
  if (request.url.endsWith('/committees')) return response(committees);
  return response([]);
}
const writes = h => h.requests.filter(request => ['POST', 'PUT', 'DELETE'].includes(request.options.method));
async function screen(fetch = fixture, session) { const h = createLiveHarness({ fetch, session }); h.screen(path); await h.flush(); return h; }

test('Minhas, Entrar and Criar separate the list, request and creation forms', async () => {
  const h = await screen();
  const labels = h.all('TouchableOpacity').filter(button => button.accessibilityRole === 'tab').map(button => button.accessibilityLabel);
  assert.deepEqual(labels, ['Minhas', 'Entrar', 'Criar', 'Gerenciar']);
  assert.equal(h.button('Minhas').accessibilityState.selected, true);
  assert.ok(h.input('Nome, chave ou responsável'));
  assert.throws(() => h.input('NomeDaOrganizacao')); assert.throws(() => h.button('Solicitar acesso'));
  await h.press('Entrar');
  assert.ok(h.input('NomeDaOrganizacao')); assert.ok(h.button('Solicitar acesso'));
  assert.throws(() => h.input('Nome, chave ou responsável')); assert.doesNotMatch(h.text(), /SUAS ORGANIZAÇÕES/);
  await h.press('Criar');
  assert.ok(h.input('Digite o nome da organização')); assert.throws(() => h.input('NomeDaOrganizacao'));
  assert.throws(() => h.button('Solicitar acesso')); h.unmount();
});

test('ordinary members retain Minhas and invitations without a management tab', async () => {
  const h = await screen(request => request.url.endsWith('/organization-invitations/mine') ? response([invitation]) : fixture(request, [org(1, 'MEMBER')]));
  assert.deepEqual(h.all('TouchableOpacity').filter(button => button.accessibilityRole === 'tab').map(button => button.accessibilityLabel), ['Minhas', 'Entrar', 'Criar']);
  await h.press('Ver convites (1)'); assert.ok(h.button('Aceitar convite de Diretório Alfa'));
  await h.press('Voltar'); assert.equal(h.button('Minhas').accessibilityState.selected, true); h.unmount();
});

test('returning to Minhas resumes list polling and discards the join draft', async () => {
  const h = await screen(); await h.press('Entrar');
  h.input('NomeDaOrganizacao').onChangeText('Equipe_2'); await h.flush();
  assert.deepEqual(h.intervals(), []); await h.press('Minhas'); assert.deepEqual(h.intervals(), [15000]);
  await h.press('Entrar'); assert.equal(h.input('NomeDaOrganizacao').value, ''); h.unmount();
});

test('organization search is local and includes name, key and responsible without exposing a directory', async () => {
  const h = await screen(request => fixture(request, [org(), org(2)]));
  const count = h.requests.length;
  h.input('Nome, chave ou responsável').onChangeText('aLfA'); h.render();
  assert.match(h.text(), /Diretório Alfa/); assert.doesNotMatch(h.text(), /Centro Acadêmico Minerva/); assert.equal(h.requests.length, count);
  h.input('Nome, chave ou responsável').onChangeText('ana costa'); h.render(); assert.match(h.text(), /Minerva/);
  h.input('Nome, chave ou responsável').onChangeText('missing'); h.render(); assert.match(h.text(), /Nenhuma organização corresponde/); h.unmount();
});

test('a member reaches committee requests while Manage stays hidden for the selected object', async () => {
  const h = await screen(request => fixture(request, [org(1, 'MEMBER'), org(2)]));
  assert.equal(h.all('TouchableOpacity').some(button => button.accessibilityLabel === 'Gerenciar'), false);
  await h.press('Acessar Centro Acadêmico Minerva'); assert.match(h.text(), /Comissão de Eventos 2/);
  await h.press('Solicitar entrada em Comissão de Eventos 2');
  assert.equal(writes(h)[0].url.endsWith('/committees/10/join-requests'), true);
  assert.equal(writes(h)[0].options.body, undefined);
  await h.press('Selecionar Diretório Alfa'); assert.match(h.text(), /Transferir liderança/);
  await h.press('Selecionar Centro Acadêmico Minerva'); assert.doesNotMatch(h.text(), /Transferir liderança|Excluir organização/); h.unmount();
});

for (const role of ['ORG_VICE_OWNER', 'ORG_SUBOWNER']) {
  test(`${role} has only its organization controls and cannot transfer ownership`, async () => {
    const h = await screen(request => fixture(request, [org(1, role)])); await h.press('Gerenciar');
    assert.doesNotMatch(h.text(), /Transferir liderança/);
    assert.equal(h.all('TouchableOpacity').some(button => button.accessibilityLabel === 'Convidar para organização'), role === 'ORG_VICE_OWNER');
    await h.press('Comissões'); assert.match(h.text(), /Nova comissão/);
    assert.equal(h.all('TouchableOpacity').some(button => button.accessibilityLabel === 'Excluir Comissão de Eventos 2'), role === 'ORG_VICE_OWNER'); h.unmount();
  });
}

test('unknown and inherited role names never show management permissions', async () => {
  for (const role of ['ADMIN', 'SYSADMIN', 'toString']) {
    const h = await screen(request => fixture(request, [org(1, role)]));
    assert.equal(h.all('TouchableOpacity').some(button => button.accessibilityLabel === 'Gerenciar'), false); h.unmount();
  }
});

test('organization validation stays inline and sends only normalized editable fields', async () => {
  const h = await screen(); await h.press('Criar'); await h.press('Criar organização');
  assert.equal(writes(h).length, 0); assert.match(h.text(), /Informe o nome|Use #/);
  h.input('Digite o nome da organização').onChangeText('  Equipe   de Apoio  ');
  h.input('NomeSemEspacos').onChangeText(' #MiNeRvA '); h.render(); await h.press('Criar organização');
  assert.deepEqual(JSON.parse(writes(h)[0].options.body), { name: 'Equipe de Apoio', accessKey: '#MiNeRvA', listed: true });
  assert.doesNotMatch(h.text(), /case-sensitive|permanente|Chave disponível/); h.unmount();
});

test('keys typed without a hash or pasted with one produce the same canonical key', () => {
  for (const input of ['Equipe_2', '#Equipe_2', '  Equipe_2  ', '  #Equipe_2  ']) {
    assert.equal(forms.normalizeAccessKey(input), '#Equipe_2');
    assert.equal(forms.validateAccessKey(input), true);
  }
  for (const input of ['', '#', 'a', '#a', 'Equipe 2', '##Equipe', 'Equipe#2', 'a'.repeat(51)]) {
    assert.notEqual(forms.validateAccessKey(input), true);
  }
  assert.equal(forms.validateAccessKey('a'.repeat(50)), true);
});

test('create accepts a key without asking the user to type the prefix', async () => {
  const h = await screen(); await h.press('Criar');
  h.input('Digite o nome da organização').onChangeText('Equipe de Apoio');
  h.input('NomeSemEspacos').onChangeText('Equipe_2'); h.render();
  assert.equal(h.input('NomeSemEspacos').value, 'Equipe_2');
  await h.press('Criar organização');
  assert.deepEqual(JSON.parse(writes(h)[0].options.body), { name: 'Equipe de Apoio', accessKey: '#Equipe_2', listed: true });
  h.unmount();
});

test('join accepts typed and pasted keys with exactly one prefix in the API query', async () => {
  for (const value of ['MiNeRvA', '#MiNeRvA']) {
    const h = await screen();
    await h.press('Entrar');
    h.input('NomeDaOrganizacao').onChangeText(value); h.render();
    assert.equal(h.input('NomeDaOrganizacao').value, 'MiNeRvA');
    await h.press('Solicitar acesso');
    assert.equal(new URL(writes(h)[0].url).searchParams.get('accessKey'), '#MiNeRvA');
    h.unmount();
  }
});

test('a successful access request clears the key and starts the next draft without submission errors', async () => {
  const h = await screen();
  await h.press('Entrar');
  h.input('NomeDaOrganizacao').onChangeText('Minerva'); await h.flush();
  await h.press('Solicitar acesso');
  assert.equal(h.input('NomeDaOrganizacao').value, '');
  assert.match(h.text(), /Solicitação enviada/);
  assert.doesNotMatch(h.text(), /Use de 2 a 50/);
  h.input('NomeDaOrganizacao').onChangeText('N'); await h.flush();
  assert.doesNotMatch(h.text(), /Use de 2 a 50/);
  await h.input('NomeDaOrganizacao').onBlur(); await h.flush();
  assert.match(h.text(), /Use de 2 a 50/);
  await h.press('Solicitar acesso');
  assert.equal(writes(h).length, 1);
  h.unmount();
});

test('a rejected access request retains the key and shows the server error', async () => {
  const h = await screen(request => request.options.method === 'POST'
    ? response({ message: 'Organização indisponível.' }, 409) : fixture(request));
  await h.press('Entrar');
  h.input('NomeDaOrganizacao').onChangeText('Minerva'); await h.flush();
  await h.press('Solicitar acesso');
  assert.equal(h.input('NomeDaOrganizacao').value, 'Minerva');
  assert.match(h.text(), /Organização indisponível/);
  assert.doesNotMatch(h.text(), /Solicitação enviada/);
  h.unmount();
});

test('an empty submission after success is still rejected without another API call', async () => {
  const h = await screen();
  await h.press('Entrar');
  h.input('NomeDaOrganizacao').onChangeText('Minerva'); await h.flush();
  await h.press('Solicitar acesso'); await h.press('Solicitar acesso');
  assert.equal(h.input('NomeDaOrganizacao').value, '');
  assert.match(h.text(), /Use de 2 a 50/);
  assert.doesNotMatch(h.text(), /Solicitação enviada/);
  assert.equal(writes(h).length, 1);
  h.unmount();
});

test('a blur during the success refresh cannot validate a cleared field', async () => {
  const refresh = deferred(); let submitted = false;
  const h = await screen(request => {
    if (request.options.method === 'POST') { submitted = true; return response({ success: true }, 201); }
    if (submitted && request.url.endsWith('/organizations/mine')) return refresh.promise;
    return fixture(request);
  });
  await h.press('Entrar');
  h.input('NomeDaOrganizacao').onChangeText('Minerva'); await h.flush();
  const sending = h.press('Solicitar acesso'); await h.flush();
  await h.input('NomeDaOrganizacao').onBlur(); await h.flush();
  refresh.resolve(response([org()])); await sending;
  assert.equal(h.input('NomeDaOrganizacao').value, '');
  assert.match(h.text(), /Solicitação enviada/);
  assert.doesNotMatch(h.text(), /Use de 2 a 50/);
  h.unmount();
});

for (const change of ['blur', 'account', 'server']) {
  test(`a success refresh finishing after ${change} cannot clear the current join draft`, async () => {
    const refresh = deferred(); let submitted = false, held = false;
    const h = await screen(request => {
      if (request.options.method === 'POST') { submitted = true; return response({ success: true }, 201); }
      if (submitted && !held && request.url.endsWith('/organizations/mine')) { held = true; return refresh.promise; }
      return fixture(request);
    });
    await h.press('Entrar');
    h.input('NomeDaOrganizacao').onChangeText('Minerva'); await h.flush();
    const sending = h.press('Solicitar acesso'); await h.flush();
    if (change === 'blur') h.setFocus(false);
    if (change === 'account') h.setSession({ token: 'test-session', userId: 2 });
    if (change === 'server') { h.api.API_BASE_URL = 'https://other.example.com'; h.render(); }
    await h.flush();
    if (change === 'account') { await h.press('Entrar'); h.input('NomeDaOrganizacao').onChangeText('NovaEquipe'); await h.flush(); }
    const draft = h.input('NomeDaOrganizacao').value;
    refresh.resolve(response([org()])); await sending;
    assert.doesNotMatch(h.text(), /Solicitação enviada/);
    assert.equal(h.input('NomeDaOrganizacao').value, draft);
    h.unmount();
  });
}

test('editing displays the existing key without a duplicate prefix and saves a canonical replacement', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Editar organização');
  assert.equal(h.input('ChaveDaOrganizacao').value, 'Minerva');
  h.input('ChaveDaOrganizacao').onChangeText('NovaChave'); h.render(); await h.press('Salvar alterações');
  assert.equal(JSON.parse(writes(h)[0].options.body).accessKey, '#NovaChave');
  h.unmount();
});

test('organization invitations validate email and keep SMTP and membership out of the request', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Convidar para organização');
  h.input('Digite pelo menos 3 letras').onChangeText('wrong@example'); h.render(); await h.press('Enviar convite');
  assert.equal(writes(h).length, 0); assert.match(h.text(), /Escolha uma pessoa da lista ou digite o e-mail completo/);
  h.input('Digite pelo menos 3 letras').onChangeText('  Pedro@Example.com\u200b '); h.render(); await h.press('Enviar convite');
  assert.deepEqual(JSON.parse(writes(h)[0].options.body), { email: 'pedro@example.com' });
  assert.match(writes(h)[0].url, /organizations\/1\/invitations$/); h.unmount();
});

for (const accept of [true, false]) {
  test(`recipient ${accept ? 'accepts' : 'declines'} organization invitation using the existing contract`, async () => {
    let invitations = [invitation];
    const h = await screen(request => {
      if (request.url.endsWith('/organization-invitations/mine')) return response(invitations);
      if (request.url.endsWith('/organization-invitations/30/respond')) { invitations = []; return response({ success: true }); }
      return fixture(request);
    });
    await h.press('Ver convites (1)'); assert.match(h.text(), /Válido até/);
    await h.press(`${accept ? 'Aceitar' : 'Recusar'} convite de Diretório Alfa`);
    assert.deepEqual(JSON.parse(writes(h)[0].options.body), { accept });
    assert.match(h.text(), /Você não tem convites/); h.unmount();
  });
}

test('expired organization invitation remains an error and is removed after the backend conflict', async () => {
  let invitations = [invitation];
  const h = await screen(request => {
    if (request.url.endsWith('/organization-invitations/mine')) return response(invitations);
    if (request.url.endsWith('/organization-invitations/30/respond')) { invitations = []; return response({ message: 'Este convite expirou.' }, 409); }
    return fixture(request);
  });
  await h.press('Ver convites (1)'); await h.press('Aceitar convite de Diretório Alfa');
  assert.match(h.text(), /Este convite expirou/); assert.equal(h.alerts.length, 0); assert.match(h.text(), /Você não tem convites/); h.unmount();
});

test('ownership transfer refreshes the role and sends no global role or owner in the body', async () => {
  let role = 'ORG_OWNER';
  const h = await screen(request => {
    if (request.url.endsWith('/members/2/make-owner')) { role = 'MEMBER'; return response({ newOwnerId: 2 }); }
    return fixture(request, [org(1, role)]);
  });
  await h.press('Gerenciar'); await h.press('Transferir liderança'); await h.press('Transferir para Pedro Rocha');
  const confirmation = h.confirmations.at(-1); assert.match(confirmation.message, /membro comum/);
  await confirmation.onConfirm(); await h.flush();
  assert.equal(writes(h)[0].options.body, undefined); assert.equal(writes(h).length, 1);
  assert.doesNotMatch(h.text(), /Transferir liderança|Excluir organização/); assert.match(h.text(), /Comissões/); h.unmount();
});

test('a stale transfer confirmation cannot mutate a new account with the same token string', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Transferir liderança'); await h.press('Transferir para Pedro Rocha');
  const confirm = h.confirmations.at(-1).onConfirm;
  h.setSession({ userId: 99 }); await h.flush(); await confirm(); await h.flush();
  assert.equal(writes(h).length, 0); h.unmount();
});

test('committee create and edit normalize spaces and never send organization or membership fields', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Comissões'); await h.press('Nova comissão');
  h.input('Ex: Comissão de Eventos 2').onChangeText('  Comissão   de  Ação 2  '); h.input('Finalidade desta comissão').onChangeText('  Finalidade  '); h.render();
  await h.press('Criar comissão'); assert.deepEqual(JSON.parse(writes(h)[0].options.body), { name: 'Comissão de Ação 2', description: 'Finalidade' });
  await h.press('Editar Comissão de Eventos 2'); h.input('Ex: Comissão de Eventos 2').onChangeText('Comissão de Eventos 3'); h.render();
  await h.press('Salvar alterações'); assert.equal(writes(h)[1].options.method, 'PUT'); assert.equal(writes(h)[1].url.endsWith('/committees/10'), true); h.unmount();
});

test('multiple taps share one write and polling stays paused while its response is pending', async () => {
  const pending = deferred(); const h = await screen(request => request.url.endsWith('/organizations/1/invitations') ? pending.promise : fixture(request));
  await h.press('Gerenciar'); await h.press('Convidar para organização'); h.input('Digite pelo menos 3 letras').onChangeText('person@example.com'); h.render(); await h.advance(500);
  const submit = h.button('Enviar convite').onPress; const first = submit(), second = submit(); await h.flush();
  assert.equal(writes(h).length, 1); const count = h.requests.length; await h.advance(30000); assert.equal(h.requests.length, count); assert.deepEqual(h.intervals(), []);
  pending.resolve(response({}, 201)); await Promise.all([first, second]); await h.flush(); assert.equal(writes(h).length, 1); h.unmount();
});

for (const change of ['blur', 'logout', 'server']) {
  test(`late invitation success after ${change} cannot show success or clear another form`, async () => {
    const pending = deferred(); const h = await screen(request => request.url.endsWith('/organizations/1/invitations') ? pending.promise : fixture(request));
    await h.press('Gerenciar'); await h.press('Convidar para organização'); h.input('Digite pelo menos 3 letras').onChangeText('person@example.com'); h.render();
    const submitting = h.button('Enviar convite').onPress(); await h.flush();
    if (change === 'blur') h.setFocus(false);
    if (change === 'logout') h.setSession({ token: null });
    if (change === 'server') h.api.API_BASE_URL = 'https://other.example.com';
    pending.resolve(response({}, 201)); await submitting; await h.flush(); assert.equal(h.alerts.length, 0); h.unmount();
  });
}

test('pull to refresh coalesces an active silent read and preserves rendered cards', async () => {
  const pending = deferred(); let hold = false;
  const h = await screen(request => hold && request.url.endsWith('/organizations/mine') ? pending.promise : fixture(request));
  hold = true; await h.advance(15000); const count = h.requests.length;
  const control = h.all('RefreshControl')[0]; const manual = control.onRefresh(); h.render();
  assert.equal(h.requests.length, count); assert.equal(h.all('RefreshControl')[0].refreshing, true); assert.match(h.text(), /Centro Acadêmico/);
  pending.resolve(response([org()])); await manual; await h.flush(); assert.equal(h.all('RefreshControl')[0].refreshing, false); h.unmount();
});

test('malformed read bodies retain the last valid organization list', async () => {
  let invalid = false; const h = await screen(request => invalid && request.url.endsWith('/organizations/mine') ? response({ token: 'private' }) : fixture(request));
  invalid = true; await h.advance(15000); assert.match(h.text(), /Centro Acadêmico Minerva/); assert.match(h.text(), /Não foi possível atualizar/); assert.doesNotMatch(h.text(), /private/); h.unmount();
});

test('unexpected server error bodies never expose credentials or SQL in the interface', async () => {
  const h = await screen(request => request.url.endsWith('/organizations/1/invitations') ? response({ message: 'SQL private credentials' }, 500) : fixture(request));
  await h.press('Gerenciar'); await h.press('Convidar para organização'); h.input('Digite pelo menos 3 letras').onChangeText('person@example.com'); h.render(); await h.press('Enviar convite');
  assert.doesNotMatch(h.text(), /SQL private/); assert.match(h.text(), /Não foi possível concluir/); h.unmount();
});

test('member filters and actions preserve per-object promotion rules', async () => {
  const h = await screen(request => fixture(request, [org(1, 'ORG_SUBOWNER')])); await h.press('Gerenciar'); await h.press('Membros');
  await h.press('Membro'); assert.doesNotMatch(h.text(), /Ana Costa/); await h.press('Ações de Pedro Rocha');
  assert.match(h.text(), /Comissões do integrante|Remover integrante/); assert.doesNotMatch(h.text(), /Elevar papel|Rebaixar papel/); h.unmount();
});

test('committee and organization validation agree on normalized names and length limits', () => {
  assert.equal(forms.normalizeOrganizationName('\u0085Área\u00a0\u2009Comum\ufeff'), 'Área Comum');
  for (const name of ['Comissão de Eventos 2', 'RH', 'rh', 'Equipe_2', '  Área   de Apoio  ', 'a'.repeat(50)]) assert.equal(forms.validateCommitteeName(name), true);
  for (const name of ['a', 'a'.repeat(51), '<script>', "x' OR 1=1", 'a\u200bx', 'Nome@2']) assert.notEqual(forms.validateCommitteeName(name), true);
  assert.equal(forms.validateAccessKey(' #MiNerVa '), true); assert.notEqual(forms.validateAccessKey('#a'), true);
});

test('failed invitation reads have an explicit retry and never report an empty inbox', async () => {
  let failed = true;
  const h = await screen(request => request.url.endsWith('/organization-invitations/mine')
    ? failed ? response({}, 503) : response([invitation]) : fixture(request));
  assert.match(h.text(), /Não foi possível consultar seus convites/); assert.doesNotMatch(h.text(), /Você não tem convites/);
  failed = false; await h.press('Atualizar convites'); await h.press('Ver convites (1)'); assert.match(h.text(), /Diretório Alfa/); h.unmount();
});

test('an old confirmation callback cannot resume or confirm a newer dialog in the same context', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Transferir liderança'); await h.press('Transferir para Pedro Rocha');
  const old = h.confirmations.at(-1); old.onClosed(); await h.flush();
  await h.press('Transferir para Pedro Rocha'); const next = h.confirmations.at(-1);
  old.onClosed(); await h.flush(); assert.deepEqual(h.intervals(), []);
  await old.onConfirm(); await h.flush(); assert.equal(writes(h).length, 0);
  next.onClosed(); await h.flush(); h.unmount();
});

test('an old modal close and input callback cannot clear a form in a new session', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Convidar para organização');
  const oldClose = h.button('Cancelar').onPress, oldInput = h.input('Digite pelo menos 3 letras').onChangeText;
  h.setSession({}); await h.flush(); await h.press('Gerenciar'); await h.press('Convidar para organização');
  h.input('Digite pelo menos 3 letras').onChangeText('new@example.com'); h.render(); oldInput('old@example.com'); oldClose(); await h.flush();
  assert.equal(h.input('Digite pelo menos 3 letras').value, 'new@example.com'); h.unmount();
});

test('an old committee-edit callback cannot change the target of a new committee form', async () => {
  const h = await screen(); await h.press('Gerenciar'); await h.press('Comissões');
  const oldEdit = h.button('Editar Comissão de Eventos 2').onPress;
  h.setSession({}); await h.flush(); await h.press('Gerenciar'); await h.press('Comissões'); await h.press('Nova comissão');
  h.input('Ex: Comissão de Eventos 2').onChangeText('Comissão Atual'); h.render(); oldEdit(); await h.flush();
  assert.equal(h.input('Ex: Comissão de Eventos 2').value, 'Comissão Atual'); await h.press('Criar comissão');
  assert.equal(writes(h)[0].url.endsWith('/organizations/1/committees'), true); assert.equal(writes(h)[0].options.method, 'POST'); h.unmount();
});

test('a failed initial detail read is never presented as a confirmed empty list', async () => {
  const h = await screen(request => request.url.endsWith('/members') ? response({}, 503) : fixture(request));
  await h.press('Gerenciar'); assert.match(h.text(), /Não foi possível atualizar os dados/); assert.match(h.text(), /\.\.\./);
  await h.press('Membros'); assert.doesNotMatch(h.text(), /Nenhum integrante corresponde/);
  await h.press('Voltar'); await h.press('Comissões'); assert.doesNotMatch(h.text(), /Nenhuma comissão cadastrada/); h.unmount();
});

test('the tapped action shows the wait for the server while the other one only dims', async () => {
  const pending = deferred();
  const h = await screen(request => request.options.method === 'POST' ? pending.promise
    : request.url.endsWith('/organization-invitations/mine') ? response([invitation]) : fixture(request, [org(1, 'MEMBER')]));
  await h.press('Ver convites (1)');
  const spinner = node => Array.isArray(node) ? node.some(spinner) : !!node && typeof node === 'object' && (node.type === 'ActivityIndicator' || spinner(node.props?.children));
  h.button('Aceitar convite de Diretório Alfa').onPress(); h.render();
  const tapped = h.button('Aceitar convite de Diretório Alfa'), other = h.button('Recusar convite de Diretório Alfa');
  assert.equal(tapped.accessibilityState.busy, true); assert.ok(spinner(tapped.children));
  assert.equal(other.accessibilityState.busy, false); assert.ok(!spinner(other.children)); assert.equal(other.disabled, true);
  pending.resolve(response({ success: true }, 201)); await h.flush();
  assert.equal(writes(h).length, 1); h.unmount();
});
