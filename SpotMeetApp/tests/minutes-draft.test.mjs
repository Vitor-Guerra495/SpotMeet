import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

// Execute the real component handlers with simulated hooks, UI primitives and API.
async function createMinutesForm(server = {}, view = {}) {
  const state = [], effects = [], requests = [];
  let cursor = 0, pending = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useEffect(callback, dependencies) {
      const index = cursor++;
      if (!effects[index] || dependencies.some((value, i) => value !== effects[index][i])) {
        effects[index] = dependencies;
        pending.push(callback);
      }
    },
  };
  const meetings = loadModule('../src/utils/meetings.ts');
  const minutes = loadModule('../src/utils/minutes.ts', { './meetings': meetings });
  const response = { meetingId: 1, status: 'DRAFT', present: [{ userId: 2, userName: 'Participante' }], ...server };
  const component = loadModule('../src/components/meetings/MinutesSection.tsx', {
    react, 'react-native': { Text: 'Text', View: 'View', ActivityIndicator: 'ActivityIndicator', TouchableOpacity: 'TouchableOpacity' },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Icon' },
    '../forms/FormField': { __esModule: true, default: 'FormField' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    './meetingStyles': { MeetingAction: 'MeetingAction', MeetingBadge: 'MeetingBadge', useMeetingStyles: () => ({ colors: {}, styles: {} }) },
    './MeetingParts': { MeetingHeader: 'MeetingHeader', PeopleGrid: 'PeopleGrid' },
    '../../utils/alerts': { showAlert() {}, confirmAction() {} },
    '../../utils/apiRequest': { async apiRequest(token, path, method = 'GET', body) {
      requests.push({ path, method, body });
      return { ok: true, data: { ...response, ...body } };
    } },
    '../../utils/syncBus': { notifySync() {} },
    '../../utils/meetings': meetings, '../../utils/minutes': minutes,
  }).default;
  const props = { meeting: { id: 1, status: 'ENDED' }, president: true, userId: 1, token: 'test-session', page: 'minutes-write', onPage() {}, onChanged() {}, ...view };
  function render() {
    cursor = 0;
    const tree = component(props);
    const queue = pending; pending = []; queue.forEach(effect => effect());
    return tree;
  }
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    return value && typeof value === 'object' ? [value, ...nodes(value.props?.children)] : [];
  }
  const find = (type, predicate) => {
    const found = nodes(render()).find(node => node.type === type && predicate(node.props));
    assert.ok(found, `Missing ${type}`); return found.props;
  };
  async function flush() { for (let i = 0; i < 5; i++) { render(); await Promise.resolve(); } }
  await flush();
  return {
    requests, flush,
    fill(label, value) { find('FormField', props => props.label === label).onChangeText(value); },
    async press(label) { find('FormButton', props => props.label === label).onPress(); await flush(); },
    errors() { return nodes(render()).filter(node => node.props?.accessibilityRole === 'alert').map(node => node.props.children.join('')); },
    fieldError(label) { return find('FormField', props => props.label === label).error; },
    toggle(label) { find('TouchableOpacity', props => props.accessibilityLabel === label).onPress(); },
    texts() { return nodes(render()).filter(node => node.type === 'Text').map(node => [node.props.children].flat().join('')); },
  };
}

for (const value of ['', '   \n\t']) {
  test(`empty draft ${JSON.stringify(value)} is rejected before the API write`, async () => {
    const form = await createMinutesForm();
    for (const label of ['Assuntos tratados', 'Decisões tomadas', 'Observações (opcional)']) form.fill(label, value);
    await form.press('Salvar Rascunho');
    assert.equal(form.requests.filter(request => request.method !== 'GET').length, 0);
    assert.deepEqual(form.errors(), ['Escreva algo na ata antes de salvar o rascunho.']);
  });
}

for (const [label, field] of [['Assuntos tratados', 'topics'], ['Decisões tomadas', 'decisions'], ['Observações (opcional)', 'notes']]) {
  test(`draft with only ${field} is accepted after correcting an empty draft`, async () => {
    const form = await createMinutesForm();
    await form.press('Salvar Rascunho');
    form.fill(label, 'Texto parcial');
    await form.press('Salvar Rascunho');
    const writes = form.requests.filter(request => request.method !== 'GET');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].method, 'PUT');
    assert.equal(writes[0].body[field], 'Texto parcial');
    assert.deepEqual(form.errors(), []);
  });
}

test('partial draft does not satisfy the requirements for submitting minutes', async () => {
  const form = await createMinutesForm();
  form.fill('Observações (opcional)', 'Texto parcial');
  await form.press('Enviar para Aprovação');
  assert.equal(form.requests.filter(request => request.method !== 'GET').length, 0);
});

test('draft and submission show the error under the field and above the buttons', async () => {
  const form = await createMinutesForm();
  await form.press('Salvar Rascunho');
  assert.equal(form.fieldError('Assuntos tratados'), 'Escreva algo na ata antes de salvar o rascunho.');
  assert.deepEqual(form.errors(), ['Escreva algo na ata antes de salvar o rascunho.']);
  form.fill('Observações (opcional)', 'Texto parcial');
  await form.press('Enviar para Aprovação');
  assert.equal(form.fieldError('Assuntos tratados'), 'Registre os assuntos tratados.');
  assert.equal(form.fieldError('Decisões tomadas'), 'Registre as decisões tomadas.');
  assert.deepEqual(form.errors(), ['Registre os assuntos tratados.']);
});

test('the tie rule chosen in the form goes with the minutes', async () => {
  const form = await createMinutesForm();
  form.fill('Assuntos tratados', 'Contas');
  form.fill('Decisões tomadas', 'Aprovar');
  form.toggle('Aprovar a ata em caso de empate');
  await form.press('Enviar para Aprovação');
  const writes = form.requests.filter(request => request.method !== 'GET');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/meetings/1/minutes/submit');
  assert.equal(writes[0].body.tieApproves, true);
});

test('minutes read the tie rule and the rejected versions from the server', () => {
  const meetings = loadModule('../src/utils/meetings.ts');
  const minutes = loadModule('../src/utils/minutes.ts', { './meetings': meetings });
  const read = minutes.readMinutes({
    meetingId: 1, status: 'IN_APPROVAL', tieApproves: true, present: [],
    versions: [{ number: 1, decisions: 'Aprovar', totalApproved: 1, totalRejected: 1, totalPending: 0, tieApproves: false,
      answers: [{ userId: 2, userName: 'Bruno', approved: false, reason: 'Falta a sala.', respondedAt: '2026-11-27T10:00:00' }] },
      { number: 0 }, 'x'],
  });
  assert.equal(read.tieApproves, true);
  assert.equal(read.versions.length, 1);
  assert.equal(read.versions[0].answers[0].reason, 'Falta a sala.');
  assert.equal(minutes.tieRuleText(true), 'No empate, a ata é aprovada.');
  assert.equal(minutes.tieRuleText(false), 'No empate, a ata é reprovada.');
  assert.equal(minutes.approvalText({ totalApproved: 1, totalRejected: 1 }), 'Houve empate, e a regra escolhida no envio aprova a ata.');
  assert.equal(minutes.approvalText({ totalApproved: 2, totalRejected: 1 }), 'A maioria de quem respondeu aprovou.');
  assert.equal(minutes.readMinutes({ meetingId: 1 }).versions.length, 0);
});

test('the approved card names the reason of the result, majority or tie rule', async () => {
  for (const [yes, no, reason] of [[2, 1, 'A maioria de quem respondeu aprovou.'], [1, 1, 'Houve empate, e a regra escolhida no envio aprova a ata.']]) {
    const card = await createMinutesForm(
      { status: 'APPROVED', tieApproves: true, closedAt: '2026-11-27T10:00:00', totalApproved: yes, totalRejected: no, totalPending: 0 },
      { page: 'card' });
    const texts = card.texts();
    assert.ok(texts.some(text => text.startsWith('Aprovada em ') && text.endsWith(reason)), texts.join(' | '));
    assert.ok(!texts.some(text => text.includes('pela maioria')), texts.join(' | '));
  }
});

test('without another entry the card says the minutes cannot be sent instead of asking to write them', async () => {
  const nobody = 'Ninguém além de você registrou entrada nesta reunião, então não há quem aprove a ata e ela não pode ser enviada.';
  const alone = await createMinutesForm({ status: null, present: [{ userId: 1, userName: 'Presidente' }] }, { page: 'card' });
  assert.ok(alone.texts().includes(nobody), alone.texts().join(' | '));
  assert.ok(!alone.texts().some(text => text.startsWith('Registre o que foi tratado')));
  const draft = await createMinutesForm({ status: 'DRAFT', updatedAt: '2026-11-27T10:00:00', present: [] }, { page: 'card' });
  assert.ok(draft.texts().includes(nobody), draft.texts().join(' | '));
  const others = await createMinutesForm({ status: null, present: [{ userId: 1, userName: 'Presidente' }, { userId: 2, userName: 'Participante' }] }, { page: 'card' });
  assert.ok(others.texts().includes('Registre o que foi tratado e decidido. Só você, presidente, escreve a ata.'), others.texts().join(' | '));
  assert.ok(!others.texts().includes(nobody));
});

test('the editor without another entry does not ask to correct the attendance, which no longer registers entries', async () => {
  const form = await createMinutesForm({ status: 'DRAFT', present: [{ userId: 1, userName: 'Presidente' }] });
  const texts = form.texts();
  assert.ok(texts.includes('Não dá para enviar: ninguém além de você registrou entrada nesta reunião.'), texts.join(' | '));
  assert.ok(texts.includes('Depois do término, a entrada não é mais registrada; a ata pode ficar salva como rascunho.'), texts.join(' | '));
  assert.ok(!texts.some(text => text.includes('Corrija a presença')));
});
