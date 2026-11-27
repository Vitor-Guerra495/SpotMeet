import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

const polls = loadModule('../src/utils/polls.ts');
const meetings = loadModule('../src/utils/meetings.ts');
const pdfPages = loadModule('../src/utils/pdfPages.ts', { './helpTopics': loadModule('../src/utils/helpTopics.ts'), './meetings': meetings, './polls': polls });

const ENTERED = '2026-11-22T10:00:00';
const LEFT = '2026-11-22T10:30:00';

function person(userId, enteredAt = null, leftAt = null) {
  return { userId, userName: `Pessoa ${userId}`, response: 'ACCEPTED', responseComment: null, enteredAt, enteredByName: null, leftAt, leftByName: null };
}

function openPoll(canVote) {
  return { id: 5, question: 'Aprovar a pauta?', description: null, openedByName: 'Ana', openedAt: ENTERED, closed: false, closedAt: null,
    closedByName: null, closedAutomatically: false, eligible: 2, totalVotes: 1, canVote, myVote: null, result: null,
    yes: null, no: null, abstain: null, votes: null, notVoted: null };
}

// Renders the real vote component with simulated hooks, UI primitives and API, and returns what it shows
// and how to press its checkboxes, options and buttons.
async function renderPolls({ participants, poll, page = 'card', president = false, userId = 2, status = 'IN_PROGRESS', list, onPending, failed = false }) {
  const state = [], effects = [], requests = [], confirms = [];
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
  const component = loadModule('../src/components/meetings/MeetingPolls.tsx', {
    react, 'react-native': { ActivityIndicator: 'ActivityIndicator', Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View' },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Icon' },
    '../forms/FormField': { __esModule: true, default: 'FormField' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    './meetingStyles': { MeetingAction: 'MeetingAction', MeetingBadge: 'MeetingBadge', useMeetingStyles: () => ({ colors: {}, styles: {} }) },
    './MeetingParts': { MeetingHeader: 'MeetingHeader' },
    '../ui/PdfButton': { __esModule: true, default: 'PdfButton' },
    '../../utils/alerts': { showAlert() {}, confirmAction(title, message, onConfirm) { confirms.push({ title, message, onConfirm }); } },
    '../../utils/apiRequest': { async apiRequest(token, path, method = 'GET', body) { requests.push({ path, method, body }); return failed ? { ok: false, error: 'Falhou.' } : { ok: true, data: list ?? [poll] }; } },
    '../../utils/syncBus': { notifySync() {} },
    '../../utils/meetings': meetings,
    '../../utils/pdfPages': pdfPages,
    '../../utils/pdfExport': { pdfFileName: name => `${name}.pdf` },
    '../../utils/polls': polls,
  }).default;
  const meeting = { id: 1, status, participants, title: 'Reunião de dezembro', committeeName: 'Comissão de Finanças', startsAt: ENTERED, endsAt: '2026-11-22T11:00:00' };
  const props = { meeting, president, userId, token: 'test-session', page, onPage() {}, onChanged() {}, onPending };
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
  const text = node => [node.props.children].flat(Infinity).filter(part => typeof part === 'string' || typeof part === 'number').join('');
  async function view() {
    for (let i = 0; i < 5; i++) { render(); await Promise.resolve(); }
    const tree = nodes(render());
    const of = (type, role) => tree.filter(node => node.type === type && (!role || node.props.accessibilityRole === role));
    const boxes = of('TouchableOpacity', 'checkbox'), radios = of('TouchableOpacity', 'radio'), buttons = of('FormButton');
    return {
      texts: of('Text').map(text),
      actions: of('MeetingAction').map(node => node.props.label),
      badges: of('MeetingBadge').map(node => node.props.text),
      fields: of('FormField').map(node => node.props.label),
      pdf: of('PdfButton').map(node => node.props),
      boxes: boxes.map(node => ({ label: node.props.accessibilityLabel, checked: node.props.accessibilityState.checked, disabled: node.props.disabled })),
      buttons: buttons.map(node => ({ label: node.props.label, disabled: Boolean(node.props.disabled) })),
      check(label) { boxes.find(node => node.props.accessibilityLabel === label).props.onPress(); },
      choose(label) { radios.find(node => nodes(node.props.children).some(child => child.type === 'Text' && text(child) === label)).props.onPress(); },
      type(label, value) { of('FormField').find(node => node.props.label === label).props.onChangeText(value); },
      value(label) { return of('FormField').find(node => node.props.label === label).props.value; },
      tap(label) { return buttons.find(node => node.props.label === label).props.onPress(); },
    };
  }
  const first = await view();
  return { ...first, view, confirms, posts: () => requests.filter(request => request.method === 'POST') };
}

test('a member who left sees why they no longer vote and has no vote button', async () => {
  const view = await renderPolls({ participants: [person(1, ENTERED), person(2, ENTERED, LEFT)], poll: openPoll(false) });
  assert.ok(view.texts.includes('Você registrou saída e não vota mais.'));
  assert.ok(!view.texts.includes('Só quem registrou entrada vota.'));
  assert.ok(!view.actions.includes('Votar Agora'));
});

test('a member who never entered still sees the entry rule', async () => {
  const view = await renderPolls({ participants: [person(1, ENTERED), person(2)], poll: openPoll(false) });
  assert.ok(view.texts.includes('Só quem registrou entrada vota.'));
  assert.ok(!view.actions.includes('Votar Agora'));
});

test('a member inside the meeting can still vote', async () => {
  const view = await renderPolls({ participants: [person(1, ENTERED), person(2, ENTERED)], poll: openPoll(true) });
  assert.ok(view.texts.includes('Você ainda não votou.'));
  assert.ok(view.actions.includes('Votar Agora'));
});

test('the vote page tells who left that they can no longer vote', async () => {
  const view = await renderPolls({ participants: [person(1, ENTERED), person(2, ENTERED, LEFT)], poll: openPoll(false), page: 'poll-5' });
  assert.ok(view.texts.includes('Você registrou saída da reunião e não pode mais votar.'));
  assert.ok(!view.texts.includes('Só quem registrou entrada na reunião vota.'));
});

test('who left is not counted among the people who can vote now', async () => {
  const participants = [person(1, ENTERED), person(2, ENTERED), person(3, ENTERED, LEFT), person(4)];
  const view = await renderPolls({ participants, poll: openPoll(false), page: 'poll-open', president: true, userId: 1 });
  assert.ok(view.texts.some(line => line.startsWith('2 pessoas podem votar agora.')), view.texts.join(' | '));
});

const inside = [person(1, ENTERED), person(2, ENTERED)];
const pollWith = changes => ({ ...openPoll(true), secret: false, allowVoteChange: false, showPartialResult: false, ...changes });
const myVote = (choice, justification = null) => ({ userId: 2, userName: 'Pessoa 2', choice, justification, votedAt: ENTERED });
// Bodies are built inside the loaded module, so they are compared as plain data.
const plain = value => JSON.parse(JSON.stringify(value));

test('the reader keeps the options and an older server reads as a nominal vote without change', () => {
  const [older, current] = polls.readPolls([openPoll(true), pollWith({ secret: true, allowVoteChange: true })]);
  assert.deepEqual([older.secret, older.allowVoteChange, older.showPartialResult], [false, false, false]);
  assert.deepEqual([current.secret, current.allowVoteChange, current.showPartialResult], [true, true, false]);
});

test('opening a vote sends the options, and the secret vote turns off and locks the partial result', async () => {
  const screen = await renderPolls({ participants: inside, poll: pollWith({}), page: 'poll-open', president: true, userId: 1 });
  assert.deepEqual(screen.boxes.map(box => [box.label, box.checked, box.disabled]),
    [['Votação secreta', false, false], ['Permitir trocar o voto', false, false], ['Mostrar resultado parcial', false, false]]);
  screen.check('Mostrar resultado parcial');
  let view = await screen.view();
  assert.equal(view.boxes[2].checked, true);
  view.check('Votação secreta');
  view = await screen.view();
  assert.deepEqual(view.boxes.map(box => [box.checked, box.disabled]), [[true, false], [false, false], [false, true]]);
  assert.ok(view.texts.includes('A votação secreta não mostra resultado parcial.'));
  assert.ok(view.texts.some(line => line.includes('O voto é secreto e não pode ser trocado.')), view.texts.join(' | '));
  view.check('Permitir trocar o voto');
  view = await screen.view();
  assert.ok(view.texts.some(line => line.includes('O voto é secreto e pode ser trocado enquanto a votação estiver aberta.')));
  assert.ok(view.texts.some(line => line === '2 pessoas podem votar agora.'));
  view.type('Pergunta', 'Eleger a chapa?');
  view = await screen.view();
  await view.tap('Abrir Votação');
  assert.deepEqual(plain(screen.posts().map(post => post.body)),
    [{ question: 'Eleger a chapa?', description: null, secret: true, allowVoteChange: true, showPartialResult: false }]);
});

test('a vote opened without options is nominal and cannot be changed, as before', async () => {
  const screen = await renderPolls({ participants: inside, poll: pollWith({}), page: 'poll-open', president: true, userId: 1 });
  assert.ok(screen.texts.some(line => line.includes('O voto é nominal e não pode ser trocado.')));
  screen.type('Pergunta', 'Aprovar a pauta?');
  await (await screen.view()).tap('Abrir Votação');
  assert.deepEqual(plain(screen.posts()[0].body), { question: 'Aprovar a pauta?', description: null, secret: false, allowVoteChange: false, showPartialResult: false });
});

test('with the change allowed, who voted sees the vote and changes it, but not to the same choice', async () => {
  const poll = pollWith({ allowVoteChange: true, myVote: myVote('YES') });
  const card = await renderPolls({ participants: inside, poll });
  assert.ok(!card.actions.includes('Votar Agora'));
  const screen = await renderPolls({ participants: inside, poll, page: 'poll-5' });
  assert.ok(screen.texts.includes('Seu voto: Sim'));
  assert.ok(screen.texts.includes('TROCAR O VOTO'));
  assert.deepEqual(screen.buttons, [{ label: 'Trocar Voto', disabled: true }]);
  screen.choose('Sim');
  let view = await screen.view();
  assert.equal(view.buttons[0].disabled, true);
  view.choose('Não');
  view = await screen.view();
  assert.equal(view.buttons[0].disabled, false);
  await view.tap('Trocar Voto');
  assert.deepEqual(screen.confirms.map(item => [item.title, item.message]), [['Trocar voto', 'Trocar o seu voto para Não?']]);
  await screen.confirms[0].onConfirm();
  assert.deepEqual(plain(screen.posts().map(post => post.body)), [{ choice: 'NO', justification: null }]);
});

test('changing an abstention starts from its justification and erases it only on purpose', async () => {
  const poll = pollWith({ allowVoteChange: true, myVote: myVote('ABSTAIN', 'Falta o orçamento.') });
  const screen = await renderPolls({ participants: inside, poll, page: 'poll-5' });
  screen.choose('Abstenção');
  let view = await screen.view();
  assert.equal(view.value('Justificativa (opcional)'), 'Falta o orçamento.');
  assert.equal(view.buttons[0].disabled, true);
  view.type('Justificativa (opcional)', '');
  view = await screen.view();
  assert.equal(view.buttons[0].disabled, false);
  await view.tap('Trocar Voto');
  await screen.confirms[0].onConfirm();
  assert.deepEqual(plain(screen.posts().map(post => post.body)), [{ choice: 'ABSTAIN', justification: null }]);
});

test('without the change, the vote stays as it is and the page says so', async () => {
  const screen = await renderPolls({ participants: inside, poll: pollWith({ canVote: false, myVote: myVote('YES') }), page: 'poll-5' });
  assert.ok(screen.texts.includes('Seu voto: Sim'));
  assert.ok(!screen.texts.includes('TROCAR O VOTO'));
  assert.deepEqual(screen.buttons, []);
});

test('a secret vote has no justification and tells the voter that nobody sees the vote', async () => {
  const nominal = await renderPolls({ participants: inside, poll: pollWith({}), page: 'poll-5' });
  nominal.choose('Abstenção');
  assert.ok((await nominal.view()).fields.includes('Justificativa (opcional)'));

  const screen = await renderPolls({ participants: inside, poll: pollWith({ secret: true }), page: 'poll-5' });
  assert.ok(screen.badges.includes('Secreta'));
  screen.choose('Abstenção');
  const view = await screen.view();
  assert.ok(!view.fields.includes('Justificativa (opcional)'));
  assert.ok(view.texts.some(line => line.includes('Seu voto é secreto: ninguém vê em que você votou, nem o presidente.')));
  await view.tap('Confirmar Voto');
  assert.equal(screen.confirms[0].message, 'Confirmar voto: Abstenção? Não será possível trocar.');
  await screen.confirms[0].onConfirm();
  assert.deepEqual(plain(screen.posts()[0].body), { choice: 'ABSTAIN', justification: null });
});

test('the president of a secret vote sees how many voted and who is missing, without a count', async () => {
  const poll = pollWith({ secret: true, canVote: false, notVoted: [{ userId: 3, userName: 'Pessoa 3' }] });
  const screen = await renderPolls({ participants: inside, poll, page: 'poll-5', president: true, userId: 1 });
  assert.ok(screen.texts.some(line => line.endsWith('1 de 2 votaram.')));
  assert.ok(!screen.texts.includes('CONTAGEM AO VIVO'));
  assert.ok(screen.texts.includes('FALTAM VOTAR (1)'));
  assert.ok(screen.texts.includes('Votação secreta: a contagem só aparece no encerramento, e ninguém vê quem votou em quê.'));
});

test('with the partial result, the others see the numbers without the names', async () => {
  const hidden = await renderPolls({ participants: inside, poll: pollWith({ canVote: false }), page: 'poll-5' });
  assert.ok(!hidden.texts.includes('RESULTADO PARCIAL'));
  const screen = await renderPolls({ participants: inside, poll: pollWith({ canVote: false, showPartialResult: true, yes: 1, no: 0, abstain: 0 }), page: 'poll-5' });
  assert.ok(screen.texts.includes('RESULTADO PARCIAL'));
  assert.ok(screen.texts.some(line => line.endsWith('1 de 2 votaram.')));
  assert.ok(!screen.texts.some(line => line.startsWith('QUEM VOTOU')));
  assert.ok(screen.texts.some(line => line.startsWith('Os números já aparecem para todos.')));
});

test('a closed secret vote shows the result without who voted what', async () => {
  const poll = pollWith({ secret: true, closed: true, closedAt: LEFT, closedByName: 'Ana', canVote: false, totalVotes: 2, result: 'APPROVED',
    yes: 1, no: 0, abstain: 1, notVoted: [], myVote: myVote('YES') });
  const screen = await renderPolls({ participants: inside, poll, page: 'poll-5' });
  assert.ok(screen.texts.includes('Aprovada por 1 a 0, 1 abstenção'));
  assert.ok(screen.texts.includes('Votação secreta: o resultado não mostra quem votou em quê.'));
  assert.ok(!screen.texts.some(line => line.startsWith('QUEM VOTOU EM QUÊ')));
  assert.ok(screen.texts.includes('Seu voto: Sim'));
});

test('the Votações tab counts the open votes that wait for the person', async () => {
  const counts = [];
  const open = pollWith({ id: 5 });
  const voted = pollWith({ id: 6, allowVoteChange: true, myVote: myVote('YES') });
  const closed = pollWith({ id: 7, closed: true, canVote: false });
  await renderPolls({ participants: inside, poll: open, list: [open, voted, closed], onPending: count => counts.push(count) });
  assert.equal(counts.at(-1), 1);
  await renderPolls({ participants: inside, poll: open, list: [open, voted, closed], president: true, userId: 1, onPending: count => counts.push(count) });
  assert.equal(counts.at(-1), 2);
  assert.equal(polls.pendingPolls([open, voted, closed], false), 1);
  assert.equal(polls.pendingPolls([], true), 0);
});

test('the Votações tab explains an empty list and a failed load instead of staying blank', async () => {
  let screen = await renderPolls({ participants: inside, poll: openPoll(true), list: [] });
  assert.ok(screen.texts.includes('Nenhuma votação aberta. Quando o presidente abrir uma, ela aparece aqui.'));
  screen = await renderPolls({ participants: inside, poll: openPoll(true), list: [], president: true, userId: 1 });
  assert.ok(screen.texts.includes('Nenhuma votação aberta nesta reunião.'));
  assert.ok(screen.actions.includes('Abrir Votação'));
  screen = await renderPolls({ participants: inside, poll: openPoll(false), status: 'ENDED', list: [] });
  assert.ok(screen.texts.includes('Nenhuma votação foi aberta nesta reunião.'));
  screen = await renderPolls({ participants: inside, poll: openPoll(true), failed: true });
  assert.ok(screen.texts.includes('Não foi possível carregar as votações. O aplicativo tenta de novo em alguns segundos.'));
});

test('the Votações tab exports the votes of the meeting to PDF, with only what the person sees', async () => {
  const closed = pollWith({ id: 5, question: 'Aprovar <o> orçamento?', closed: true, closedAt: LEFT, closedByName: 'Ana', canVote: false, totalVotes: 2,
    result: 'APPROVED', yes: 1, no: 0, abstain: 1, myVote: myVote('ABSTAIN', 'Faltou informação.'),
    votes: [{ userId: 1, userName: 'Pessoa 1', choice: 'YES', justification: null, votedAt: ENTERED }, myVote('ABSTAIN', 'Faltou informação.')], notVoted: [] });
  const secret = pollWith({ id: 6, question: 'Eleger a chapa?', secret: true, closed: true, closedAt: LEFT, closedByName: 'Ana', canVote: false, totalVotes: 2,
    result: 'REJECTED', yes: 0, no: 2, abstain: 0, myVote: myVote('NO'), votes: null, notVoted: [] });
  const open = pollWith({ id: 7, question: 'Trocar o fornecedor?', canVote: false, notVoted: [{ userId: 2, userName: 'Pessoa 2' }] });
  const screen = await renderPolls({ participants: inside, poll: closed, list: [closed, secret, open] });
  assert.equal(screen.pdf.length, 1);
  assert.equal(screen.pdf[0].label, 'Exportar Votações em PDF');
  assert.equal(screen.pdf[0].fileName, 'Votações - Reunião de dezembro.pdf');
  const html = screen.pdf[0].html();
  assert.ok(html.includes('<h1>Votações da reunião</h1>'));
  assert.ok(html.includes('Reunião de dezembro · Comissão de Finanças'));
  assert.ok(html.includes('3 votações nesta reunião.'));
  assert.ok(html.includes('1. Aprovar &lt;o&gt; orçamento?') && !html.includes('<o>'));
  assert.ok(html.includes('Aprovada por 1 a 0, 1 abstenção'));
  assert.ok(html.includes('<td>Pessoa 1</td><td>Sim</td>'));
  assert.ok(html.includes('<td>Pessoa 2</td><td>Abstenção</td><td>Faltou informação.</td>'));
  assert.ok(html.includes('Rejeitada por 2 a 0'));
  assert.ok(html.includes('Votação secreta: o resultado não mostra quem votou em quê.'));
  assert.ok(html.includes('Em andamento') && html.includes('Faltam votar (1)'));
  assert.ok(!html.includes('Seu voto'), 'the own vote of a secret vote stays out of the file');
  assert.ok(!html.includes('votaram até agora'), 'without the partial result, a member does not see the count of an open vote');
});

test('the export button appears only when the meeting has votes', async () => {
  const screen = await renderPolls({ participants: inside, poll: openPoll(true), list: [] });
  assert.equal(screen.pdf.length, 0);
});

test('the president sees in the PDF how many voted in an open vote', async () => {
  const open = pollWith({ id: 7, question: 'Trocar o fornecedor?', canVote: false, totalVotes: 1, eligible: 2 });
  const screen = await renderPolls({ participants: inside, poll: open, list: [open], president: true, userId: 1 });
  assert.ok(screen.pdf[0].html().includes('1 de 2 votaram até agora.'));
});
