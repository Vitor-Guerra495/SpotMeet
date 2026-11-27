import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

const help = loadModule('../src/utils/helpTopics.ts');
const pdfPages = loadModule('../src/utils/pdfPages.ts', { './helpTopics': help, './meetings': loadModule('../src/utils/meetings.ts'), './polls': loadModule('../src/utils/polls.ts') });
const { ADMIN_ACCESS, BASIC_ACCESS, HELP_TOPICS, canSeeTopic, helpAccessFrom, relatedTopics, searchTopics, visibleTopics } = help;

const MEMBER = { ...BASIC_ACCESS };
const PRESIDENT = { ...BASIC_ACCESS, president: true };
const SUBOWNER = { ...BASIC_ACCESS, leader: true };
const OWNER = { ...BASIC_ACCESS, leader: true, ownerOrVice: true };
// Copies results out of the loader context, so deepEqual compares only the content.
const ids = topics => [...topics].map(topic => topic.id);
const access = (...args) => ({ ...helpAccessFrom(...args) });
const topic = id => HELP_TOPICS.find(item => item.id === id);

test('the roles come from the organizations of the user and the committees they preside', () => {
  assert.deepEqual(access([], []), MEMBER);
  assert.deepEqual(access([{ myRole: 'MEMBER' }], [{ committeeId: 2 }]), PRESIDENT);
  assert.deepEqual(access([{ myRole: 'MEMBER' }, { myRole: 'ORG_SUBOWNER' }], []), SUBOWNER);
  assert.deepEqual(access([{ myRole: 'ORG_VICE_OWNER' }], []), OWNER);
  assert.deepEqual(access([{ myRole: 'ORG_OWNER' }], []), OWNER);
  assert.deepEqual(access({ error: 'x' }, null), MEMBER);
});

test('a member sees Primeiros Passos, Membro and Problemas e soluções', () => {
  const shown = visibleTopics(MEMBER);
  const basic = item => item.profile === 'all' || item.profile === 'member' || item.profile === 'problems';
  assert.ok(shown.length > 0);
  assert.ok(shown.every(basic));
  assert.equal(shown.length, HELP_TOPICS.filter(basic).length);
});

test('Problemas e soluções reaches everyone except the administrator, with two related topics each', () => {
  const problems = HELP_TOPICS.filter(item => item.profile === 'problems');
  assert.equal(problems.length, 8);
  for (const reader of [MEMBER, PRESIDENT, SUBOWNER, OWNER]) assert.ok(problems.every(item => canSeeTopic(item, reader)));
  assert.ok(!problems.some(item => canSeeTopic(item, ADMIN_ACCESS)));
  for (const item of problems) {
    assert.equal(item.related.length, 2);
    assert.ok(item.related.every(id => HELP_TOPICS.some(other => other.id === id)), item.id);
  }
  assert.ok(ids(searchTopics('sem resposta do servidor', MEMBER)).includes('problema-conexao'));
  assert.ok(ids(searchTopics('spam', MEMBER)).includes('problema-codigo'));
  assert.deepEqual(ids(relatedTopics(topic('problema-conexao'), MEMBER)), ['entrar']);
});

test('the president part appears only for who presides a committee', () => {
  assert.ok(!ids(visibleTopics(MEMBER)).includes('abrir-votacao'));
  assert.ok(ids(visibleTopics(PRESIDENT)).includes('abrir-votacao'));
  assert.ok(!ids(visibleTopics(PRESIDENT)).includes('comissoes'));
});

test('the subowner sees committees and members, but not the access requests', () => {
  const shown = ids(visibleTopics(SUBOWNER));
  assert.ok(shown.includes('comissoes') && shown.includes('integrantes'));
  assert.ok(!shown.includes('pedidos'));
  assert.ok(ids(visibleTopics(OWNER)).includes('pedidos'));
});

test('the administrator part appears only in the administrator help, without Primeiros Passos', () => {
  assert.ok(visibleTopics(ADMIN_ACCESS).every(item => item.profile === 'admin'));
  assert.equal(visibleTopics(ADMIN_ACCESS).length, HELP_TOPICS.filter(item => item.profile === 'admin').length);
  for (const access of [MEMBER, PRESIDENT, SUBOWNER, OWNER]) {
    assert.ok(!HELP_TOPICS.filter(item => item.profile === 'admin').some(item => canSeeTopic(item, access)));
  }
});

test('the search follows the same filter', () => {
  assert.ok(!ids(searchTopics('votação', MEMBER)).includes('abrir-votacao'));
  assert.ok(ids(searchTopics('votação', PRESIDENT)).includes('abrir-votacao'));
  assert.deepEqual(ids(searchTopics('solicitações', SUBOWNER)), ['comissoes']);
  assert.ok(ids(searchTopics('solicitações', OWNER)).includes('pedidos'));
  assert.deepEqual(ids(searchTopics('bloquear', MEMBER)), []);
  assert.deepEqual(ids(searchTopics('bloquear', ADMIN_ACCESS)), ['admin-bloquear']);
});

test('"Veja também" leaves out the topics the person cannot see', () => {
  assert.deepEqual(ids(relatedTopics(topic('organizacao'), MEMBER)), ['convite-comissao']);
  assert.deepEqual(ids(relatedTopics(topic('organizacao'), OWNER)), ['convite-comissao', 'pedidos']);
  assert.deepEqual(ids(relatedTopics(topic('comissoes'), SUBOWNER)), ['integrantes']);
  assert.deepEqual(ids(relatedTopics(topic('aprovar-ata'), MEMBER)), ['presenca']);
});

// Renders the real HelpCenter with simulated UI primitives and returns what it shows.
function renderHelp(props) {
  const react = { createElement: (type, elementProps, ...children) => ({ type, props: { ...elementProps, children } }) };
  const component = loadModule('../src/components/settings/HelpCenter.tsx', {
    react, 'react-native': { ActivityIndicator: 'ActivityIndicator', Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity', View: 'View' },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Icon' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    '../ui/PdfButton': { __esModule: true, default: 'PdfButton' },
    '../meetings/meetingStyles': { useMeetingStyles: () => ({ colors: {}, styles: {} }) },
    '../../utils/helpTopics': help,
    '../../utils/pdfPages': pdfPages,
  }).default;
  const nodes = value => Array.isArray(value) ? value.flatMap(nodes)
    : value && typeof value === 'object' ? [value, ...nodes(value.props?.children)] : [];
  const text = node => [node.props.children].flat(Infinity).filter(part => typeof part === 'string' || typeof part === 'number').join('');
  const tree = nodes(component({ topicId: null, onOpenTopic() {}, query: '', onQuery() {}, openProfile: null, onOpenProfile() {}, ...props }));
  return {
    texts: tree.filter(node => node.type === 'Text').map(text),
    buttons: tree.filter(node => node.type === 'FormButton').map(node => node.props),
    rows: tree.filter(node => node.type === 'TouchableOpacity' && node.props.accessibilityLabel).map(node => node.props.accessibilityLabel),
    pdf: tree.filter(node => node.type === 'PdfButton').map(node => node.props),
  };
}

const PARTS = ['Primeiros Passos', 'Membro', 'Presidente da comissão', 'Líderes da organização', 'Administrador do sistema', 'Problemas e soluções'];
const parts = view => view.texts.filter(line => PARTS.includes(line));

test('the help screen shows only the parts of the role', () => {
  assert.deepEqual(parts(renderHelp({ access: MEMBER })), ['Primeiros Passos', 'Membro', 'Problemas e soluções']);
  assert.deepEqual(parts(renderHelp({ access: { ...SUBOWNER, president: true } })), ['Primeiros Passos', 'Membro', 'Presidente da comissão', 'Líderes da organização', 'Problemas e soluções']);
  assert.deepEqual(parts(renderHelp({ access: ADMIN_ACCESS })), ['Administrador do sistema']);
  const leaders = renderHelp({ access: SUBOWNER, openProfile: 'owner' });
  assert.ok(leaders.texts.includes('2 tópicos · Dono, vice-líder e subdono'));
  assert.ok(leaders.rows.includes('Gerenciar integrantes e papéis') && !leaders.rows.includes('Aprovar pedidos de acesso'));
});

test('while loading and without connection the basic parts stay available', () => {
  const loading = renderHelp({ access: null });
  assert.ok(loading.texts.includes('Carregando os tópicos do seu perfil.'));
  assert.deepEqual(parts(loading), ['Primeiros Passos', 'Membro', 'Problemas e soluções']);
  let retried = 0;
  const offline = renderHelp({ access: BASIC_ACCESS, offline: true, onRetry: () => { retried++; } });
  assert.ok(offline.texts.includes('Sem conexão com o servidor.'));
  offline.buttons.find(button => button.label === 'Tentar Novamente').onPress();
  assert.equal(retried, 1);
});

test('a hidden topic does not open and "Veja também" lists only visible topics', () => {
  assert.ok(!renderHelp({ access: MEMBER, topicId: 'pedidos' }).texts.includes('Aprovar pedidos de acesso'));
  const page = renderHelp({ access: MEMBER, topicId: 'organizacao' });
  assert.ok(page.texts.includes('VEJA TAMBÉM'));
  assert.deepEqual(page.rows, ['Responder a um convite de comissão']);
});

test('the manual PDF has the same parts and topics the person sees', () => {
  const view = renderHelp({ access: MEMBER });
  assert.equal(view.pdf.length, 1);
  assert.equal(view.pdf[0].label, 'Baixar Manual em PDF');
  assert.equal(view.pdf[0].fileName, 'Manual do SpotMeet.pdf');
  const html = view.pdf[0].html();
  assert.ok(html.includes('<h1>Manual do SpotMeet</h1>'));
  assert.ok(html.includes('Tópicos do seu perfil: Primeiros Passos, Membro, Problemas e soluções.'));
  for (const item of visibleTopics(MEMBER)) assert.ok(html.includes(item.title.replace(/&/g, '&amp;')), item.title);
  assert.ok(!html.includes('Aprovar pedidos de acesso') && !html.includes('Presidente da comissão'));
  const admin = renderHelp({ access: ADMIN_ACCESS }).pdf[0].html();
  assert.ok(admin.includes('Tópicos do seu perfil: Administrador do sistema.'));
  assert.ok(!admin.includes('Primeiros Passos'));
});

test('the manual button waits for the roles and leaves the search results alone', () => {
  assert.equal(renderHelp({ access: null }).pdf.length, 0);
  assert.equal(renderHelp({ access: MEMBER, query: 'ata' }).pdf.length, 0);
  assert.equal(renderHelp({ access: BASIC_ACCESS, offline: true }).pdf.length, 1);
});
