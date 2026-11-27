import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveHarness, deferred, response } from './helpers/live-sync-harness.mjs';

test('periodic refresh waits for the callback and coalesces mutation events while busy', async () => {
  const h = createLiveHarness(), pending = deferred();
  let calls = 0;
  h.hook(() => h.useLiveSync(async () => { if (++calls === 1) await pending.promise; }, { intervalMs: 4000 }));
  await h.advance(8000);
  assert.equal(calls, 1);
  h.bus.notifySync('MEMBERS_MUTATED'); h.bus.notifySync('REQUESTS_MUTATED');
  await h.flush(); assert.equal(calls, 1);
  pending.resolve(); await h.flush();
  assert.equal(calls, 2);
  await h.advance(4000); assert.equal(calls, 3);
  h.unmount();
});

test('background removes the timer and foreground triggers exactly one refresh with wildcard events', async () => {
  const h = createLiveHarness(); let calls = 0;
  h.hook(() => h.useLiveSync(async () => { calls++; }, { intervalMs: 15000 }));
  h.setVisibility('background');
  assert.deepEqual(h.intervals(), []);
  await h.advance(60000); assert.equal(calls, 0);
  h.setVisibility('active'); await h.flush();
  assert.equal(calls, 1); assert.deepEqual(h.intervals(), [15000]);
  await h.advance(15000); assert.equal(calls, 2);
  h.unmount();
});

test('blur, disabled forms and unmount remove polling and event subscriptions', async () => {
  const h = createLiveHarness(); let calls = 0, enabled = true;
  h.hook(() => h.useLiveSync(async () => { calls++; }, { enabled, intervalMs: 15000, eventTypes: ['MEMBERS_MUTATED'] }));
  h.setFocus(false); h.bus.notifySync('MEMBERS_MUTATED');
  await h.advance(30000); assert.equal(calls, 0); assert.deepEqual(h.intervals(), []);
  h.setFocus(true); enabled = false; h.render();
  h.bus.notifySync('MEMBERS_MUTATED'); await h.advance(30000); assert.equal(calls, 0);
  enabled = true; h.render(); await h.flush(); assert.equal(calls, 1);
  h.unmount(); h.bus.notifySync('MEMBERS_MUTATED'); await h.advance(30000);
  assert.equal(calls, 1); assert.deepEqual(h.intervals(), []);
});

test('events-only mode handles foreground and recovers after a failed callback', async () => {
  const h = createLiveHarness(); let calls = 0;
  h.hook(() => h.useLiveSync(async () => { if (++calls === 1) throw new Error('test failure'); },
    { intervalMs: 0, eventTypes: ['MEMBERS_MUTATED', 'VISIBILITY_RESTORED'] }));
  h.bus.notifySync('MEMBERS_MUTATED'); await h.flush();
  h.bus.notifySync('REQUESTS_MUTATED'); await h.flush(); assert.equal(calls, 1);
  h.setVisibility('inactive'); h.setVisibility('active'); await h.flush();
  assert.equal(calls, 2); assert.deepEqual(h.intervals(), []);
  h.unmount();
});

test('initial, manual and automatic refresh requests share one in-flight operation', async () => {
  const h = createLiveHarness(), pending = deferred(); let calls = 0;
  h.hook(() => h.useRefreshRequest('organization-1'));
  const work = async ({ isCurrent }) => { calls++; await pending.promise; return isCurrent() ? 'fresh' : undefined; };
  const initial = h.value.run(work), manual = h.value.run(work), automatic = h.value.run(work);
  await h.flush(); assert.equal(calls, 1);
  pending.resolve();
  assert.deepEqual(await Promise.all([initial, manual, automatic]), ['fresh', 'fresh', 'fresh']);
  assert.equal(calls, 1); h.unmount();
});

for (const change of ['background', 'blur', 'unmount', 'session', 'server', 'organization']) {
  test(`late response is discarded after ${change}, including when the transport ignores abort`, async () => {
    const h = createLiveHarness(), pending = deferred(); let key = 'first', signal, scopeActive, applied = 0;
    h.hook(() => h.useRefreshRequest(key));
    const reading = h.value.run(async context => {
      signal = context.signal; scopeActive = context.isCurrentScope;
      await pending.promise;
      if (context.isCurrent()) applied++;
    });
    await h.flush();
    if (change === 'background') h.setVisibility('background');
    if (change === 'blur') h.setFocus(false);
    if (change === 'unmount') h.unmount();
    if (change === 'session') h.setSession({ token: 'other-session' });
    if (change === 'server') h.api.API_BASE_URL = 'https://other.example.com';
    if (change === 'organization') { key = 'second'; h.render(); }
    if (change !== 'server') assert.equal(signal.aborted, true);
    pending.resolve(); await reading; assert.equal(applied, 0);
    assert.equal(scopeActive(), change === 'background' || change === 'blur');
    h.unmount();
  });
}

test('canceled request finishes before a replacement runs, and a 15-second timeout allows recovery', async () => {
  const h = createLiveHarness(), old = deferred(); let calls = 0, firstSignal;
  h.hook(() => h.useRefreshRequest());
  const first = h.value.run(async ({ signal }) => { firstSignal = signal; calls++; await old.promise; });
  await h.flush(); h.value.cancel();
  const next = h.value.run(async () => { calls++; return 'replacement'; });
  await h.flush(); assert.equal(calls, 1); assert.equal(firstSignal.aborted, true);
  old.resolve(); await first; assert.equal(await next, 'replacement'); assert.equal(calls, 2);
  let timeoutSignal;
  const slow = h.value.run(({ signal }) => new Promise(resolve => {
    timeoutSignal = signal; signal.addEventListener('abort', () => resolve());
  }));
  await h.flush(); await h.advance(15000); await slow;
  assert.equal(timeoutSignal.aborted, true);
  assert.equal(await h.value.run(async () => 'recovered'), 'recovered');
  h.unmount();
});

test('changing session version or server cancels reads even when the token string stays the same', async () => {
  for (const change of ['version', 'server']) {
    const h = createLiveHarness(), pending = deferred(); let signal, writes = 0;
    h.hook(() => h.useRefreshRequest());
    const reading = h.value.run(async context => {
      signal = context.signal; await pending.promise; if (context.isCurrent()) writes++;
    });
    await h.flush();
    if (change === 'version') h.setSession({});
    else { h.api.API_BASE_URL = 'https://new.example.com'; h.render(); }
    assert.equal(signal.aborted, true);
    pending.resolve(); await reading; assert.equal(writes, 0);
    h.unmount();
  }
});

const org = (id = 1, myRole = 'ORG_OWNER') => ({ id, myRole, name: `Organização ${id}`, accessKey: `#Org${id}`,
  ownerName: `Dono ${id}`, ownerId: 1, approved: true, status: 'APPROVED', totalMembers: 1, totalCommittees: 1 });
const members = [{ userId: 2, name: 'Integrante Original', email: 'other@example.com', role: 'MEMBER' }];
const committee = [{ id: 10, name: 'ComissaoOriginal', description: '', leaderName: 'Líder', totalMembers: 1 }];
const orgPath = '../src/screens/OrganizationScreen.tsx';
const adminPath = '../src/screens/admin/AdminOrganizationsScreen.tsx';
const monitorPath = '../src/screens/admin/AdminMonitoringReportsScreen.tsx';
function organizationFetch(request, organizations = [org()]) {
  if (request.url.endsWith('/organizations/mine')) return response(organizations);
  if (request.url.endsWith('/members')) return response(members);
  if (/\/members\/\d+\/committees$/.test(request.url)) return response([{ committeeId: 10, committeeName: 'ComissaoOriginal', linked: false }]);
  if (request.url.endsWith('/committees')) return response(committee);
  return response([]);
}

test('organization editing pauses reads, retains drafts and refreshes once after closing', async () => {
  const h = createLiveHarness({ fetch: request => organizationFetch(request) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  assert.match(h.text(), /Organização 1/); assert.deepEqual(h.intervals(), [15000]);
  await h.pressIcon('create-outline');
  h.input('Digite o nome da organização').onChangeText('Nome ainda não salvo'); h.render();
  const count = h.requests.length;
  h.bus.notifySync('MEMBERS_MUTATED'); await h.advance(45000);
  assert.equal(h.requests.length, count); assert.deepEqual(h.intervals(), []);
  assert.equal(h.input('Digite o nome da organização').value, 'Nome ainda não salvo');
  h.setFocus(false); h.setFocus(true); await h.flush(); assert.equal(h.requests.length, count);
  await h.pressIcon('close-outline');
  assert.ok(h.requests.length > count); assert.deepEqual(h.intervals(), [15000]);
  h.unmount();
});

test('join and create drafts pause automatic reads only while the respective form is active', async () => {
  const h = createLiveHarness({ fetch: request => organizationFetch(request) });
  h.screen(orgPath); await h.flush();
  await h.press('Entrar'); h.input('NomeDaOrganizacao').onChangeText('#Draft'); h.render();
  // The typed key gets one preview read; after it, nothing is read while the draft is open.
  await h.advance(600); assert.ok(h.requests.at(-1).url.includes('/organizations/preview?accessKey=%23Draft'));
  const count = h.requests.length; await h.advance(30000); assert.equal(h.requests.length, count);
  await h.press('Gerenciar'); assert.deepEqual(h.intervals(), [15000]);
  await h.press('Criar'); h.input('Digite o nome da organização').onChangeText('Nome em edição'); h.render();
  const creating = h.requests.length; await h.advance(30000);
  assert.equal(h.requests.length, creating); assert.equal(h.input('Digite o nome da organização').value, 'Nome em edição');
  h.unmount();
});

test('silent HTTP failures keep organization members, committees and selection', async () => {
  let failed = false;
  const h = createLiveHarness({ fetch: request => failed ? response({ message: 'unavailable' }, 503) : organizationFetch(request) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  await h.press('Membros');
  failed = true; await h.advance(15000);
  assert.match(h.text(), /Organização 1/); assert.match(h.text(), /Integrante Original/);
  await h.pressIcon('refresh-outline'); assert.match(h.text(), /Integrante Original/);
  await h.press('Voltar'); await h.press('Comissões'); assert.match(h.text(), /ComissaoOriginal/);
  assert.equal(h.alerts.length, 0); h.unmount();
});

test('organization committee form and member-links modal pause polling until closed', async () => {
  const h = createLiveHarness({ fetch: request => organizationFetch(request) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  await h.press('Comissões'); await h.press('Nova comissão');
  h.input('Ex: Comissão de Eventos 2').onChangeText('FinanceiroRascunho'); h.render();
  const formCount = h.requests.length; await h.advance(30000);
  assert.equal(h.requests.length, formCount); assert.equal(h.input('Ex: Comissão de Eventos 2').value, 'FinanceiroRascunho');
  await h.press('Cancelar'); assert.deepEqual(h.intervals(), [15000]);
  await h.press('Voltar'); await h.press('Membros'); await h.press('Ações de Integrante Original');
  await h.press('Comissões do integrante'); assert.equal(h.all('Modal').some(modal => modal.visible), true);
  assert.deepEqual(h.intervals(), []); const modalCount = h.requests.length;
  await h.advance(30000); assert.equal(h.requests.length, modalCount);
  await h.pressIcon('close-circle-outline'); assert.deepEqual(h.intervals(), [15000]);
  assert.ok(h.requests.length > modalCount); h.unmount();
});

test('network failure and denied membership have different effects on organization data', async () => {
  let failure;
  const h = createLiveHarness({ fetch: request => {
    if (request.url.endsWith('/members') && failure === 'network') throw new Error('test offline');
    if (request.url.endsWith('/members') && failure === 'forbidden') return response({}, 403);
    return organizationFetch(request);
  } });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  await h.press('Membros');
  failure = 'network'; await h.advance(15000);
  assert.match(h.text(), /Integrante Original/);
  await h.press('Voltar'); await h.press('Comissões'); assert.match(h.text(), /ComissaoOriginal/);
  failure = 'forbidden'; await h.advance(15000);
  assert.doesNotMatch(h.text(), /Integrante Original|ComissaoOriginal/);
  h.unmount();
});

test('a successful empty organization list clears private management data', async () => {
  let organizations = [org()];
  const h = createLiveHarness({ fetch: request => organizationFetch(request, organizations) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  organizations = []; await h.advance(15000);
  assert.doesNotMatch(h.text(), /Integrante Original|ComissaoOriginal|Dono 1/);
  h.unmount();
});

test('changing organization aborts old details and ignores late bodies from the old organization', async () => {
  const stale = deferred(); let hold = false, oldSignal;
  const h = createLiveHarness({ fetch: request => {
    if (hold && request.url.endsWith('/organizations/1/members')) {
      oldSignal = request.options.signal;
      return { ...response([]), json: () => stale.promise };
    }
    if (request.url.endsWith('/organizations/2/members')) return response([{ ...members[0], name: 'Integrante da segunda' }]);
    return organizationFetch(request, [org(1), org(2)]);
  } });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  hold = true; h.bus.notifySync('MEMBERS_MUTATED'); await h.flush();
  await h.press('Selecionar Organização 2'); assert.equal(oldSignal.aborted, true);
  stale.resolve([{ ...members[0], name: 'Resposta antiga indevida' }]); await h.flush();
  await h.press('Membros');
  assert.match(h.text(), /Integrante da segunda/); assert.doesNotMatch(h.text(), /Resposta antiga indevida/);
  h.unmount();
});

test('role change is taken from the backend and removes leader-only requests and controls', async () => {
  let role = 'ORG_OWNER';
  const h = createLiveHarness({ fetch: request => request.url.endsWith('/access-requests')
    ? response([{ id: 30, userName: 'Pedido restrito', userEmail: 'request@example.com' }]) : organizationFetch(request, [org(1, role)]) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  await h.press('Solicitações');
  assert.match(h.text(), /Pedido restrito/);
  role = 'MEMBER'; await h.advance(15000);
  assert.match(h.text(), /Comissões/); assert.doesNotMatch(h.text(), /Pedido restrito/);
  assert.equal(h.all('TouchableOpacity').some(button => button.accessibilityLabel === 'Gerenciar'), false);
  assert.equal(h.all('Ionicons').some(icon => icon.name === 'arrow-up-circle-outline'), false);
  h.unmount();
});

test('organization confirmation pauses polling and an old session cannot confirm a write', async () => {
  const h = createLiveHarness({ fetch: request => organizationFetch(request) });
  h.screen(orgPath); await h.flush(); await h.press('Gerenciar');
  await h.press('Membros'); await h.press('Ações de Integrante Original');
  await h.pressIcon('arrow-up-circle-outline');
  const confirmation = h.confirmations.at(-1);
  const count = h.requests.length; await h.advance(30000); assert.equal(h.requests.length, count);
  h.setSession({ token: 'other-session' }); await h.flush();
  await confirmation.onConfirm(); await h.flush();
  assert.equal(h.requests.some(request => request.options.method === 'POST'), false);
  h.unmount();
});

test('admin manual refresh shares the active read and keeps FlatList rendered', async () => {
  const pending = deferred(); let hold = false;
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => hold ? pending.promise : response([org()]) });
  h.screen(adminPath); await h.flush(); assert.equal(h.all('FlatList').length, 1);
  hold = true; const initialCount = h.requests.length;
  await h.advance(15000); assert.equal(h.requests.length, initialCount + 2);
  await h.pressIcon('refresh');
  assert.equal(h.requests.length, initialCount + 2); assert.equal(h.all('FlatList').length, 1);
  assert.equal(h.all('RefreshControl')[0].refreshing, true);
  pending.resolve(response([org()])); await h.flush();
  assert.equal(h.all('RefreshControl')[0].refreshing, false);
  h.unmount();
});

test('admin confirmation cancellation resumes polling without writing', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: () => response([org()]) });
  h.screen(adminPath); await h.flush(); await h.press('Bloquear Organização');
  h.input('Explique o motivo').onChangeText('Dados insuficientes'); h.render(); await h.press('Confirmar bloqueio');
  const confirmation = h.confirmations.at(-1);
  assert.deepEqual(h.intervals(), []); const count = h.requests.length;
  await h.advance(30000); assert.equal(h.requests.length, count);
  confirmation.onClosed(); await h.flush(); assert.deepEqual(h.intervals(), []);
  await h.press('Cancelar');
  assert.deepEqual(h.intervals(), [15000]); assert.equal(h.requests.length, count + 2);
  assert.equal(h.requests.some(request => request.options.method === 'PATCH'), false);
  h.unmount();
});

test('admin dialog remains paused after refocus, and Android dismissal resumes reads', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: () => response([org()]) });
  h.screen(adminPath); await h.flush(); await h.press('Bloquear Organização');
  h.input('Explique o motivo').onChangeText('Dados insuficientes'); h.render(); await h.press('Confirmar bloqueio');
  const dialog = h.confirmations.at(-1), count = h.requests.length;
  h.setFocus(false); h.setFocus(true); await h.flush(); assert.equal(h.requests.length, count);
  h.setVisibility('background'); dialog.onClosed(); await h.flush();
  h.setVisibility('active'); await h.flush(); assert.equal(h.requests.length, count);
  await h.press('Cancelar'); assert.equal(h.requests.length, count + 2);
  assert.deepEqual(h.intervals(), [15000]); h.unmount();
});

test('a failed request in a parallel refresh cancels the unfinished sibling', async () => {
  let siblingSignal;
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => {
    if (request.url.endsWith('/pending')) {
      siblingSignal = request.options.signal;
      return new Promise((resolve, reject) => siblingSignal.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    throw new Error('simulated failure');
  } });
  h.screen(adminPath); await h.flush();
  assert.equal(siblingSignal.aborted, true); assert.equal(h.all('FlatList').length, 1);
  h.unmount();
});

for (const failure of ['network', 'http', 'forbidden']) {
  test(`admin refresh handles ${failure} while preserving transient failures and clearing denied data`, async () => {
    let fail = false;
    const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: () => {
      if (fail && failure === 'network') throw new Error('simulated offline');
      return fail ? response({}, failure === 'forbidden' ? 403 : 500) : response([org()]);
    } });
    h.screen(adminPath); await h.flush(); fail = true; await h.advance(15000);
    assert.equal(h.all('FlatList')[0].data.length, failure === 'forbidden' ? 0 : 1);
    assert.equal(h.alerts.length, 0); h.unmount();
  });
}

function monitoringFetch(request) {
  return request.url.endsWith('/status') ? response({ overallStatus: 'OPERATIONAL', uptimeSeconds: 60,
    database: { status: 'ONLINE', details: 'Banco conferido' }, network: { status: 'ONLINE' },
    memory: { totalMb: 100, usedMb: 25, freeMb: 75, processors: 4 } }) : response({
    totalUsers: 8, verifiedUsers: 7, usersByRole: {}, totalOrganizations: 3, approvedOrganizations: 2,
    pendingOrganizations: 1, totalCommittees: 1, totalAuditLogs: 1, recentActivities: [], generatedAt: '2026-10-11T12:00:00Z',
  });
}

test('monitoring refreshes every four seconds, keeps content on refocus and stops in the background', async () => {
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: monitoringFetch });
  h.screen(monitorPath); await h.flush(); assert.deepEqual(h.intervals(), [4000]);
  assert.match(h.text(), /Banco conferido/); const count = h.requests.length;
  await h.advance(4000); assert.equal(h.requests.length, count + 2);
  h.setFocus(false); h.setFocus(true); assert.match(h.text(), /Banco conferido/);
  await h.flush(); h.setVisibility('background'); const background = h.requests.length;
  await h.advance(20000); assert.equal(h.requests.length, background); assert.deepEqual(h.intervals(), []);
  h.setVisibility('active'); await h.flush(); assert.equal(h.requests.length, background + 2);
  h.unmount();
});

test('monitoring slow polling and pull-to-refresh use the same pair of requests', async () => {
  const pending = deferred(); let hold = false;
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => hold ? pending.promise.then(() => monitoringFetch(request)) : monitoringFetch(request) });
  h.screen(monitorPath); await h.flush(); hold = true; const count = h.requests.length;
  await h.advance(8000); assert.equal(h.requests.length, count + 2);
  h.all('RefreshControl')[0].onRefresh(); await h.flush(); assert.equal(h.requests.length, count + 2);
  assert.match(h.text(), /Banco conferido/);
  pending.resolve(); await h.flush(); assert.equal(h.all('RefreshControl')[0].refreshing, false);
  h.unmount();
});

test('monitoring preserves valid metrics on transient failure and clears them after permission denial', async () => {
  let statusCode = 200;
  const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => statusCode === 200
    ? monitoringFetch(request) : response({}, statusCode) });
  h.screen(monitorPath); await h.flush();
  statusCode = 503; await h.advance(4000); assert.match(h.text(), /Banco conferido/);
  statusCode = 403; await h.advance(4000); assert.doesNotMatch(h.text(), /Banco conferido/);
  assert.equal(h.alerts.length, 0); h.unmount();
});

for (const screen of ['organization', 'admin', 'monitoring']) {
  test(`${screen} screen rejects a delayed body from the previous session`, async () => {
    const pending = deferred(); let hold = false;
    const h = createLiveHarness({ session: { role: 'SYSADMIN' }, fetch: request => {
      const fresh = request.options.headers.Authorization === 'Bearer new-session';
      const data = screen === 'organization' ? organizationFetch(request, [{ ...org(), name: fresh ? 'Sessão atual' : 'Sessão inicial' }])
        : screen === 'admin' ? response([{ ...org(), name: fresh ? 'Sessão atual' : 'Sessão inicial' }]) : monitoringFetch(request);
      const delayedEndpoint = request.url.endsWith('/organizations/mine') || request.url.endsWith('/admin/organizations')
        || request.url.endsWith('/admin/system/status');
      return hold && !fresh && delayedEndpoint ? { ...data, json: () => pending.promise } : data;
    } });
    h.screen(screen === 'organization' ? orgPath : screen === 'admin' ? adminPath : monitorPath);
    await h.flush(); if (screen === 'organization') await h.press('Gerenciar');
    hold = true; h.bus.notifySync('ORGANIZATIONS_MUTATED'); await h.flush();
    h.setSession({ token: 'new-session' }); await h.flush();
    pending.resolve(screen === 'monitoring' ? { ...await monitoringFetch({ url: '/status' }).json(),
      database: { details: 'Resposta de sessão encerrada' } } : [{ ...org(), name: 'Resposta de sessão encerrada' }]);
    await h.flush();
    assert.doesNotMatch(h.text(), /Resposta de sessão encerrada/);
    assert.match(h.text(), screen === 'monitoring' ? /Banco conferido/ : /Sessão atual/);
    h.unmount();
  });
}
