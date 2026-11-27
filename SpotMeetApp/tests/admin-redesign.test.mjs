import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createLiveHarness, deferred, response } from './helpers/live-sync-harness.mjs';
import { loadModule } from './helpers/screen-harness.mjs';

const organizationsPath = '../src/screens/admin/AdminOrganizationsScreen.tsx';
const monitoringPath = '../src/screens/admin/AdminMonitoringReportsScreen.tsx';
const controlsPath = '../src/screens/admin/AdminControlsScreen.tsx';
const data = loadModule('../src/utils/adminData.ts');
const org = (id = 1, status = 'APPROVED') => ({ id, name: `Organização ${id}`, accessKey: `#Org${id}`, ownerId: 1, ownerName: 'Responsável',
  ownerEmailMasked: 'r***@example.com', cnpjMasked: '**.***.***/****-00', totalMembers: 3, totalCommittees: 2,
  approved: status === 'APPROVED', status, createdAt: '2026-10-14T12:00:00Z' });
const status = { overallStatus: 'OPERATIONAL', version: '1.0', uptimeSeconds: 60, timestamp: '2026-10-14T09:00:00',
  database: { status: 'ONLINE', details: 'Banco conferido' }, network: { status: 'ONLINE', details: 'Conector conferido' },
  memory: { status: 'ONLINE', totalMb: 256, usedMb: 128, freeMb: 128, maxMb: 512, usagePercent: 25, processCpuPercent: 0, processors: 4 } };
const report = { totalUsers: 0, verifiedUsers: 0, usersByRole: { USER: 0, ADMIN: 0, SYSADMIN: 1 }, totalOrganizations: 0, approvedOrganizations: 0,
  pendingOrganizations: 0, totalCommittees: 0, totalAuditLogs: 0, recentActivities: [], generatedAt: '2026-10-14T09:00:00' };
const details = { timestamp: '2026-10-14T12:00:00Z', database: { status: 'ONLINE', name: 'spotmeet_teste', version: '18', sizeBytes: 1048576, responseTimeMs: 0,
  pool: { active: 0, idle: 1, waiting: 0, total: 1, maximum: 10 }, tableRows: { users: 1, organizations: 0, organization_members: 0, access_requests: 0, organization_invitations: 0, committees: 0, committee_members: 0,
    meetings: 3, meeting_participants: 9, meeting_series: 1, meeting_files: 0, meeting_minutes: 1, minutes_responses: 2, meeting_polls: 2, poll_votes: 7, user_profile_photos: 0, audit_logs: 0 } },
  api: { version: '1.0', uptimeSeconds: 60, countersSince: '2026-10-14T11:59:00Z', requestMetricsAvailable: true, totalRequests: 0, averageResponseTimeMs: null,
    clientErrors: 0, serverErrors: 0, activeRequests: null, jvmThreads: 10, tomcatCurrentThreads: null, tomcatBusyThreads: null, topRoutes: [] }, resources: status.memory };
const writes = h => h.requests.filter(request => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.options.method));
const payload = request => JSON.parse(request.options.body);
const fillModeration = async (h, action = 'block', reason = 'Dados insuficientes') => { h.input('Explique o motivo').onChangeText(reason); h.render(); await h.press(action === 'block' ? 'Confirmar bloqueio' : 'Confirmar recusa'); };
const approveDialog = async (h, label) => { const dialog = h.confirmations.at(-1); assert.equal(dialog.confirmText, label); await dialog.onConfirm(); await h.flush(); };
const controlHarness = (fetch, role = 'SYSADMIN') => { const h = createLiveHarness({ session: { role, name: 'Administrador' }, fetch }); h.screen(controlsPath); return h; };
const monitoringFetch = request => response(request.url.endsWith('/status') ? status : request.url.endsWith('/details') ? details : report);

test('monitoring keeps technical network text in details and preserves the measured user count', async () => {
  const h = monitoringHarness(); await h.flush();
  assert.doesNotMatch(h.text(), /Conector conferido/); assert.match(h.text(), /Banco conferido/);
  const total = h.all('Text').find(node => node.style?.fontSize === 34);
  assert.equal(total.children.flat().join(''), '0');
  await h.press('Detalhes de Rede'); assert.match(h.text(), /Conector conferido/);
  assert.equal(h.requests.filter(request => request.url.endsWith('/details')).length, 0); h.unmount();
});

for (const state of ['ONLINE', 'WARNING', 'FAILURE', 'UNREACHABLE', 'DOWN']) {
  test(`monitoring preserves the backend network state ${state}`, async () => {
    const h = monitoringHarness(request => response(request.url.endsWith('/status')
      ? { ...status, network: { ...status.network, status: state } } : report));
    await h.flush();
    const networkState = h.button('Detalhes de Rede').children.flat().at(-1).props.children.flat()[0];
    assert.equal(networkState.props.value, state);
    await h.press('Detalhes de Rede');
    const expected = { ONLINE: 'Online', WARNING: 'Alerta', FAILURE: 'Falha', UNREACHABLE: 'Sem resposta', DOWN: 'Indisponível' };
    assert.ok(h.text().includes(expected[state])); h.unmount();
  });
}
const monitoringHarness = fetch => { const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: fetch ?? monitoringFetch }); h.screen(monitoringPath); return h; };

test('admin responses retain masked metadata and reject malformed identities', () => {
  const parsed = data.parseOrganizations([{ ...org(), ownerEmail: 'private@example.com', cnpj: '12345678000100' }])[0];
  assert.equal(parsed.ownerEmailMasked, 'r***@example.com'); assert.equal(parsed.cnpjMasked, '**.***.***/****-00');
  assert.equal('ownerEmail' in parsed, false); assert.equal('cnpj' in parsed, false);
  assert.throws(() => data.parseOrganizations([{ ...org(), id: '1' }])); assert.throws(() => data.parseMembers([{ userId: 0 }]));
  assert.equal(data.parseOrganizations([{ ...org(), status: null }])[0].status, 'UNKNOWN');
});

test('monitoring separates valid zero values from missing, invalid and out-of-range metrics', () => {
  for (const invalid of [null, undefined, '0', -1, NaN, Infinity, {}]) assert.equal(data.formatNumber(invalid), 'Indisponível');
  assert.equal(data.formatPercent(0), '0%'); assert.equal(data.formatPercent(101), 'Indisponível');
  assert.equal(data.formatBytes(1048576), '1 MiB'); assert.equal(data.formatBytes(1073741824), '1 GiB');
  assert.equal(data.parseResources({ processCpuPercent: null }).processCpuPercent, null);
  assert.throws(() => data.parseStatus({})); assert.throws(() => data.parseReport({ recentActivities: [{}] })); assert.throws(() => data.parseDetails({}));
});

test('timestamps distinguish the local server clock from UTC details snapshots', () => {
  assert.equal(data.formatTimestamp('2026-10-14T09:05:03.123'), '14/10/2026 09:05:03 (servidor)');
  assert.doesNotMatch(data.formatTimestamp('2026-10-14T12:05:03Z'), /servidor/);
  assert.equal(data.formatTimestamp('invalid'), 'Horário indisponível');
});

test('audit labels cover actual backend actions, including passwords, invitations and leadership', () => {
  // The whole backend is read, so actions added by later increments (meetings, minutes, polls) are covered too.
  const backend = new URL('../../backend/src/main/java/com/spotmeet/backend/', import.meta.url);
  const sources = readdirSync(backend, { recursive: true }).filter(file => file.endsWith('.java'))
    .map(file => readFileSync(new URL(file.replaceAll('\\', '/'), backend), 'utf8')).join('\n');
  const calls = [...sources.matchAll(/(?:new AuditLog\(|\.audit\()([^;]*)/g)].map(match => match[1]);
  const actions = [...new Set(calls.flatMap(call => [...call.matchAll(/"([A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+)"/g)].map(match => match[1])))];
  assert.ok(actions.length >= 66, `${actions.length} audit actions found`);
  for (const action of actions) assert.notEqual(data.auditLabel(action), 'Operação registrada', action);
  assert.equal(data.auditLabel('__proto__'), 'Operação registrada'); assert.equal(data.auditLabel('UNKNOWN_ACTION'), 'Operação registrada');
});

test('server errors hide internal details and 403 uses a clear denial message', () => {
  assert.doesNotMatch(data.apiError({ status: 500 }, 'jdbc:private-host credentials'), /jdbc|private-host|credentials/);
  assert.match(data.apiError({ status: 403 }, 'secret'), /Acesso negado/);
});

for (const role of ['USER', null]) {
  test(`all administrative screens refuse reads and writes for ${role}`, async () => {
    for (const path of [organizationsPath, monitoringPath, controlsPath]) {
      const h = createLiveHarness({ session: { role } }); h.screen(path); await h.flush(); await h.advance(60000);
      assert.match(h.text(), /Acesso restrito/); assert.equal(h.requests.length, 0); h.unmount();
    }
  });
}

test('the approval queue counts one pending organization in the singular', async () => {
  for (const [list, expected] of [[[org(2, 'PENDING')], /1 organização pendente/], [[org(2, 'PENDING'), org(3, 'PENDING')], /2 organizações pendentes/]]) {
    const h = createLiveHarness({ session: { role: 'SYSADMIN' }, params: { initialTab: 'pending' }, fetch: () => response(list) });
    h.screen(organizationsPath); await h.flush();
    assert.match(h.text(), expected); assert.doesNotMatch(h.text(), /1 organizações/); h.unmount();
  }
});

test('administrative organization search and filters use masked real list data', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => response(request.url.endsWith('/pending') ? [org(2, 'PENDING')] : [org(), org(2, 'PENDING'), org(3, 'BLOCKED')]) });
  h.screen(organizationsPath); await h.flush(); await h.press('Bloqueadas');
  assert.deepEqual(h.all('FlatList')[0].data.map(item => item.id), [3]); await h.press('Todas');
  h.input('Buscar por nome, #chave ou responsável...').onChangeText('  org2  '); h.render();
  assert.deepEqual(h.all('FlatList')[0].data.map(item => item.id), [2]);
  await h.press('Detalhes de Organização 2'); assert.match(h.text(), /r\*\*\*@example.com/); assert.match(h.text(), /CNPJ \(mascarado\)/);
  const before = h.requests.length; await h.advance(30000); assert.equal(h.requests.length, before); h.unmount();
});

for (const action of ['Aprovar', 'Recusar']) {
  test(`approval queue ${action} requires explicit confirmation and sends only allowed fields`, async () => {
    let pending = true;
    const h = createLiveHarness({ params: { initialTab: 'pending' }, session: { role: 'ADMIN' }, fetch: request => {
      if (request.options.method === 'POST') { pending = false; return response(org(2, action === 'Aprovar' ? 'APPROVED' : 'REJECTED')); }
      return response(request.url.endsWith('/pending') ? pending ? [org(2, 'PENDING')] : [] : [org(2, pending ? 'PENDING' : 'APPROVED')]);
    } });
    h.screen(organizationsPath); await h.flush(); await h.press(action); assert.equal(writes(h).length, 0);
    if (action === 'Recusar') await fillModeration(h, 'reject');
    await approveDialog(h, action); assert.equal(writes(h).length, 1);
    assert.match(writes(h)[0].url, action === 'Aprovar' ? /\/2\/approve$/ : /\/2\/reject$/);
    assert.equal(writes(h)[0].options.body === undefined, action === 'Aprovar');
    if (action === 'Recusar') assert.deepEqual(Object.keys(payload(writes(h)[0])), ['reason']);
    assert.equal(h.all('FlatList')[0].data.length, 0); h.unmount();
  });
}

for (const scenario of ['new-session', 'role', 'server', 'refocus', 'background', 'unmount']) {
  test(`old organization confirmation cannot write after ${scenario}`, async () => {
    const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: () => response([org()]) }); h.screen(organizationsPath); await h.flush();
    await h.press('Bloquear Organização'); await fillModeration(h); const callback = h.confirmations.at(-1).onConfirm;
    if (scenario === 'new-session') h.setSession({ token: 'new-session' });
    if (scenario === 'role') h.setSession({ role: 'USER' });
    if (scenario === 'server') h.api.API_BASE_URL = 'https://other.example.com';
    if (scenario === 'refocus') { h.setFocus(false); h.setFocus(true); }
    if (scenario === 'background') { h.setVisibility('background'); h.setVisibility('active'); }
    if (scenario === 'unmount') h.unmount();
    await callback(); await h.flush(); assert.equal(writes(h).length, 0); h.unmount();
  });
}

test('organization writes are serialized even when a confirmation callback is invoked twice', async () => {
  const pending = deferred(); const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => request.options.method === 'PATCH' ? pending.promise : response([org()]) });
  h.screen(organizationsPath); await h.flush(); await h.press('Bloquear Organização'); await fillModeration(h);
  const callback = h.confirmations.at(-1).onConfirm;
  const first = callback(); const second = callback(); await h.flush(); assert.equal(writes(h).length, 1);
  pending.resolve(response(org(1, 'BLOCKED'))); await first; await second; await h.flush(); assert.equal(writes(h).length, 1); h.unmount();
});

for (const role of ['ADMIN', 'SYSADMIN']) {
  test(`${role} may transfer its own organization to a current member and sends no body`, async () => {
    const h = createLiveHarness({ session: { role, userId: 1 }, fetch: request => {
      if (request.url.endsWith('/members')) return response([{ userId: 1, name: 'Dono', email: 'owner@example.com', role: 'ORG_OWNER' }, { userId: 2, name: 'Integrante', email: 'member@example.com', role: 'MEMBER' }]);
      if (request.url.endsWith('/make-owner')) return response({ organizationId: 1, previousOwnerId: 1, ownerId: 2, previousOwnerRole: 'MEMBER', ownerRole: 'ORG_OWNER' });
      return response([org()]);
    } }); h.screen(organizationsPath); await h.flush(); await h.press('Detalhes de Organização 1'); await h.press('Transferir liderança');
    assert.doesNotMatch(h.text(), /Transferir para Dono/); await h.press('Transferir para Integrante'); await approveDialog(h, 'Transferir');
    const request = writes(h)[0]; assert.match(request.url, /\/organizations\/1\/members\/2\/make-owner$/); assert.equal(request.options.body, undefined);
    assert.match(h.alerts.at(-1)[1], /membro comum/); h.unmount();
  });
}

test('ADMIN cannot select leadership targets in someone else’s organization', async () => {
  const h = createLiveHarness({ session: { role: 'ADMIN', userId: 99 }, fetch: () => response([org()]) }); h.screen(organizationsPath); await h.flush(); await h.press('Detalhes de Organização 1');
  assert.doesNotMatch(h.text(), /Transferir liderança/); assert.equal(h.requests.some(request => request.url.endsWith('/members')), false); h.unmount();
});

test('SYSADMIN can transfer an organization belonging to a different account', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN', userId: 99 }, fetch: request => response(request.url.endsWith('/members') ? [{ userId: 2, name: 'Integrante', email: 'member@example.com', role: 'MEMBER' }] : [org()]) });
  h.screen(organizationsPath); await h.flush(); await h.press('Detalhes de Organização 1'); await h.press('Transferir liderança'); assert.match(h.text(), /Transferir para Integrante/); h.unmount();
});

test('a denied transfer clears member details and never displays a success notification', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => request.url.endsWith('/make-owner') ? response({}, 403)
    : response(request.url.endsWith('/members') ? [{ userId: 2, name: 'Integrante', email: 'member@example.com', role: 'MEMBER' }] : [org()]) });
  h.screen(organizationsPath); await h.flush(); await h.press('Detalhes de Organização 1'); await h.press('Transferir liderança'); await h.press('Transferir para Integrante'); await approveDialog(h, 'Transferir');
  assert.match(h.text(), /Acesso negado/); assert.doesNotMatch(h.text(), /Transferir para Integrante|member@example.com/); assert.equal(h.alerts.length, 0); h.unmount();
});

test('monitoring does not manufacture operational status or zero counters before receiving data', async () => {
  const pending = deferred(); const h = monitoringHarness(() => pending.promise); await h.flush();
  assert.doesNotMatch(h.text(), /Operacional|Online/); assert.match(h.text(), /Indisponível/); h.unmount(); pending.resolve(response({})); await h.flush();
});

test('monitoring details use one manual query while the basic polling remains at four seconds', async () => {
  const h = monitoringHarness(); await h.flush(); assert.equal(h.requests.some(request => request.url.endsWith('/details')), false);
  await h.press('Detalhes de Banco de dados'); assert.equal(h.requests.filter(request => request.url.endsWith('/details')).length, 1);
  assert.match(h.text(), /1 MiB/); assert.match(h.text(), /Convites de organização|Pedidos de acesso/);
  for (const label of ['Reuniões', 'Convidados de reuniões', 'Repetições de reuniões', 'Anexos de reuniões', 'Atas', 'Respostas às atas', 'Votações', 'Votos', 'Fotos de perfil']) assert.ok(h.text().includes(label), label);
  await h.advance(12000); assert.equal(h.requests.filter(request => request.url.endsWith('/details')).length, 1);
  assert.deepEqual(h.intervals(), [4000]); await h.press('Atualizar detalhes'); assert.equal(h.requests.filter(request => request.url.endsWith('/details')).length, 2);
  await h.press('Fechar janela'); await h.press('Detalhes de Rede'); assert.equal(h.requests.filter(request => request.url.endsWith('/details')).length, 2);
  assert.match(h.text(), /(?:não reinicia|sem alterar) o Wi-Fi/); h.unmount();
});

test('resource details display the actual maximum heap and zero CPU without estimating missing values', async () => {
  const h = monitoringHarness(); await h.flush(); await h.press('Detalhes de Recursos');
  assert.match(h.text(), /Heap máximo512 MiB/); assert.match(h.text(), /CPU do processo0%/); assert.match(h.text(), /Uso do máximo25%/); h.unmount();
});

test('missing request metrics stay unavailable even if the backend carries numeric defaults', async () => {
  const h = monitoringHarness(request => request.url.endsWith('/details') ? response({ ...details, api: { ...details.api, requestMetricsAvailable: false } }) : monitoringFetch(request));
  await h.flush(); await h.press('Detalhes da API'); assert.match(h.text(), /Métricas de requisições indisponíveis/); assert.match(h.text(), /RequisiçõesIndisponível/); assert.match(h.text(), /Ranking indisponível/); h.unmount();
});

test('API ranking renders up to three templates and keeps unavailable Tomcat values explicit', async () => {
  const routes = Array.from({ length: 4 }, (_, i) => ({ method: 'GET', route: `/api/template${i}/{id}`, requests: i, averageResponseTimeMs: i === 0 ? null : i }));
  const h = monitoringHarness(request => request.url.endsWith('/details') ? response({ ...details, api: { ...details.api, topRoutes: routes } }) : monitoringFetch(request));
  await h.flush(); await h.press('Detalhes da API'); assert.match(h.text(), /template2/); assert.doesNotMatch(h.text(), /template3/); assert.match(h.text(), /Threads do TomcatIndisponível/); h.unmount();
});

test('a 403 from the heavy endpoint clears all administrative snapshots', async () => {
  const h = monitoringHarness(request => request.url.endsWith('/details') ? response({}, 403) : monitoringFetch(request)); await h.flush(); await h.press('Detalhes de Banco de dados');
  assert.doesNotMatch(h.text(), /Banco conferido/); assert.match(h.text(), /Acesso negado/); assert.equal(h.all('Modal').length, 0); h.unmount();
});

test('a denied heavy query cancels a concurrent basic read that could restore private snapshots', async () => {
  const pending = deferred(); let hold = false;
  const h = monitoringHarness(request => request.url.endsWith('/details') ? response({}, 403) : hold ? pending.promise : monitoringFetch(request));
  await h.flush(); hold = true; await h.advance(4000); await h.press('Detalhes de Banco de dados');
  pending.resolve(response(status)); await h.flush(); assert.doesNotMatch(h.text(), /Banco conferido/); assert.match(h.text(), /Acesso negado/); h.unmount();
});

test('failed details refresh retains the last snapshot and offers manual retry', async () => {
  let fail = false; const h = monitoringHarness(request => fail && request.url.endsWith('/details') ? response({}, 503) : monitoringFetch(request));
  await h.flush(); await h.press('Detalhes de Banco de dados'); fail = true; await h.press('Atualizar detalhes');
  assert.match(h.text(), /spotmeet_teste/); assert.match(h.text(), /Não foi possível consultar/); h.unmount();
});

for (const change of ['closed', 'session', 'server', 'background']) {
  test(`late heavy monitoring data is ignored after ${change}`, async () => {
    const pending = deferred(); const h = monitoringHarness(request => request.url.endsWith('/details') ? pending.promise : monitoringFetch(request));
    await h.flush(); const press = h.press('Detalhes de Banco de dados'); await h.flush();
    if (change === 'closed') await h.press('Fechar janela');
    if (change === 'session') h.setSession({ token: 'new-session' });
    if (change === 'server') h.api.API_BASE_URL = 'https://other.example.com';
    if (change === 'background') { h.setVisibility('background'); h.setVisibility('active'); }
    pending.resolve(response({ ...details, database: { ...details.database, name: 'OLD_PRIVATE_DB' } })); await press; await h.flush();
    assert.doesNotMatch(h.text(), /OLD_PRIVATE_DB/); h.unmount();
  });
}

for (const role of ['ADMIN', 'SYSADMIN']) {
  test(`${role} must choose a subsystem and explicitly confirm before a restart`, async () => {
    const h = controlHarness(request => response({ success: true, subsystem: payload(request).subsystem }), role);
    assert.equal(h.button('Reiniciar subsistema').disabled, true); await h.press('Reiniciar subsistema'); assert.equal(writes(h).length, 0);
    assert.throws(() => h.button('Selecionar Rede')); await h.press('Selecionar Banco de dados'); await h.press('Reiniciar subsistema'); assert.equal(writes(h).length, 0);
    await h.press('Confirmar reinício'); assert.equal(writes(h).length, 1); assert.deepEqual(payload(writes(h)[0]), { confirmation: 'RESTART_SYSTEM', subsystem: 'DATABASE', reason: 'Reinicialização rotineira de subsistemas' });
    assert.match(h.alerts.at(-1)[1], /foram renovadas/); assert.equal(h.signOutCalls.length, 0); h.unmount();
  });
}

for (const confirmation of ['', 'CONFIRM_FULL_RESE', 'confirm_full_reset', ' CONFIRM_FULL_RESET ']) {
  test(`reset rejects ${JSON.stringify(confirmation)} without issuing a destructive request`, async () => {
    const h = controlHarness(() => response({ success: true })); await h.press('Executar Reset Total do Sistema');
    h.input('Digite CONFIRM_FULL_RESET').onChangeText(confirmation); h.render(); await h.press('Executar Reset');
    assert.equal(writes(h).length, 0); assert.match(h.text(), confirmation ? /Digite exatamente/ : /Informe o texto/); assert.equal(h.signOutCalls.length, 0); h.unmount();
  });
}

for (const role of ['ADMIN', 'SYSADMIN']) {
  test(`${role} reset is explicit, preserves only the executing account and logs out on confirmed success`, async () => {
    const h = controlHarness(() => response({ success: true, adminPreserved: 'private detail ignored' }), role); await h.press('Executar Reset Total do Sistema');
    h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.render(); assert.equal(writes(h).length, 0);
    assert.match(h.text(), /Todas as outras contas/); await h.press('Executar Reset'); assert.equal(writes(h).length, 1);
    assert.deepEqual(Object.keys(payload(writes(h)[0])), ['confirmation', 'reason']); assert.equal(h.signOutCalls.length, 1);
    assert.equal(h.navigationEvents[0].routes[0].name, 'Auth'); assert.equal(h.navigationEvents[0].routes[0].params.mode, 'login');
    assert.doesNotMatch(h.alerts.at(-1)[1], /private detail/); h.unmount();
  });
}

for (const outcome of ['denied', 'server-error', 'malformed', 'false-success', 'network']) {
  test(`reset ${outcome} keeps the session and typed confirmation`, async () => {
    const h = controlHarness(() => { if (outcome === 'network') throw new Error('test offline'); return response(outcome === 'malformed' ? {} : { success: outcome !== 'false-success', message: 'Internal detail' }, outcome === 'denied' ? 403 : outcome === 'server-error' ? 500 : 200); });
    await h.press('Executar Reset Total do Sistema'); h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.render(); await h.press('Executar Reset');
    assert.equal(h.signOutCalls.length, 0); assert.equal(h.input('Digite CONFIRM_FULL_RESET').value, 'CONFIRM_FULL_RESET'); assert.equal(h.alerts.length, 0); assert.doesNotMatch(h.text(), /Internal detail/); h.unmount();
  });
}

test('parallel reset submissions issue a single request while awaiting the server', async () => {
  const pending = deferred(); const h = controlHarness(() => pending.promise); await h.press('Executar Reset Total do Sistema');
  h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.render();
  const callback = h.button('Executar Reset').onPress, first = callback(), second = callback(); await h.flush(); assert.equal(writes(h).length, 1);
  pending.resolve(response({ success: true })); await first; await second; await h.flush(); assert.equal(h.signOutCalls.length, 1); h.unmount();
});

for (const change of ['session', 'role', 'server', 'refocus', 'background', 'unmount']) {
  test(`late reset success cannot affect the app after ${change}`, async () => {
    const pending = deferred(); const h = controlHarness(() => pending.promise); await h.press('Executar Reset Total do Sistema');
    h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.render(); const submit = h.press('Executar Reset'); await h.flush(); assert.equal(writes(h).length, 1);
    if (change === 'session') h.setSession({ token: 'new-session' });
    if (change === 'role') h.setSession({ role: 'USER' });
    if (change === 'server') h.api.API_BASE_URL = 'https://other.example.com';
    if (change === 'refocus') { h.setFocus(false); h.setFocus(true); }
    if (change === 'background') { h.setVisibility('background'); h.setVisibility('active'); }
    if (change === 'unmount') h.unmount();
    pending.resolve(response({ success: true })); await submit; await h.flush(); assert.equal(h.signOutCalls.length, 0); assert.equal(h.navigationEvents.length, 0); assert.equal(h.alerts.length, 0); h.unmount();
  });
}

test('closing a critical action clears its form before reopening', async () => {
  const h = controlHarness(() => response({ success: true })); await h.press('Executar Reset Total do Sistema');
  h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.input('Descreva o motivo da ação').onChangeText('Motivo temporário'); h.render();
  await h.press('Fechar janela'); await h.press('Executar Reset Total do Sistema'); assert.equal(h.input('Digite CONFIRM_FULL_RESET').value, ''); assert.equal(h.input('Descreva o motivo da ação').value, ''); h.unmount();
});

test('changing the API server clears the critical action draft before another operation can be selected', async () => {
  const h = controlHarness(() => response({ success: true })); await h.press('Executar Reset Total do Sistema');
  h.input('Digite CONFIRM_FULL_RESET').onChangeText('CONFIRM_FULL_RESET'); h.render();
  h.api.API_BASE_URL = 'https://other.example.com'; await h.flush(); assert.equal(h.all('Modal').length, 0);
  await h.press('Executar Reset Total do Sistema'); assert.equal(h.input('Digite CONFIRM_FULL_RESET').value, '');
  assert.equal(writes(h).length, 0); h.unmount();
});

test('logout requires confirmation and clears the administrative session and navigation', async () => {
  const h = controlHarness(() => response({})); await h.press('Sair'); assert.equal(h.signOutCalls.length, 0); await approveDialog(h, 'Sair');
  assert.equal(h.signOutCalls.length, 1); assert.equal(h.navigationEvents[0].routes[0].name, 'Auth'); assert.equal(writes(h).length, 0); h.unmount();
});
