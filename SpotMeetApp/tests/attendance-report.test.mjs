import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

const meetings = loadModule('../src/utils/meetings.ts');
const reports = loadModule('../src/utils/report.ts', { './meetings': meetings });

const REPORT = {
  totalMeetings: 2, totalMinutes: 45, totalCommittees: 2, missingExit: true,
  rows: [
    { meetingId: 7, title: 'Planejamento', committeeId: 10, committeeName: 'Eventos', organizationId: 1, organizationName: 'Equipe',
      startsAt: '2026-11-10T14:00:00', enteredAt: '2026-11-10T14:02:00', leftAt: '2026-11-10T14:47:00', durationMinutes: 45, accessible: true },
    { meetingId: 9, title: 'Tabela', committeeId: 20, committeeName: 'Jogos', organizationId: 2, organizationName: 'Atlética',
      startsAt: '2026-11-03T09:00:00', enteredAt: '2026-11-03T09:01:00', leftAt: null, durationMinutes: null, accessible: false },
  ],
  organizations: [{ organizationId: 2, organizationName: 'Atlética' }, { organizationId: 1, organizationName: 'Equipe' }],
  committees: [{ committeeId: 10, committeeName: 'Eventos', organizationId: 1, organizationName: 'Equipe' },
    { committeeId: 20, committeeName: 'Jogos', organizationId: 2, organizationName: 'Atlética' }],
  memberships: [
    { organizationId: 1, organizationName: 'Equipe', role: 'ORG_SUBOWNER',
      committees: [{ committeeId: 10, committeeName: 'Eventos', role: 'COMMITTEE_ADMIN' }, { committeeId: 11, committeeName: 'Finanças', role: 'MEMBER' }] },
    { organizationId: 4, organizationName: 'Grêmio', role: 'MEMBER', committees: [] },
  ],
};

// Renders the real report component with simulated hooks, UI primitives and API.
function mountReport(data = REPORT) {
  const state = [], effects = [], requests = [], opened = [];
  let cursor = 0, pending = [];
  const react = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
    useEffect(callback, dependencies) {
      const index = cursor++;
      if (!effects[index] || dependencies.some((value, i) => value !== effects[index][i])) {
        effects[index] = dependencies;
        pending.push(callback);
      }
    },
  };
  const component = loadModule('../src/components/settings/AttendanceReport.tsx', {
    react,
    'react-native': { ActivityIndicator: 'ActivityIndicator', BackHandler: { addEventListener: () => ({ remove() {} }) },
      Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View' },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Icon' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    '../meetings/DateTimeField': { __esModule: true, default: 'DateTimeField' },
    '../meetings/meetingStyles': { MeetingBadge: 'MeetingBadge', useMeetingStyles: () => ({ colors: {}, styles: {} }) },
    '../../utils/apiRequest': { async apiRequest(token, path) { requests.push(path); return { ok: true, data }; } },
    '../../utils/meetings': meetings,
    '../../utils/report': reports,
  }).default;
  const props = { token: 'test-session', onOpenMeeting: meetingId => opened.push(meetingId) };
  const nodes = value => Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === 'object' ? [value, ...nodes(value.props?.children)] : [];
  const text = node => [node.props.children].flat(Infinity).filter(part => typeof part === 'string' || typeof part === 'number').join('');
  function render() {
    cursor = 0;
    const tree = component(props);
    const queue = pending; pending = []; queue.forEach(effect => effect());
    return nodes(tree);
  }
  async function view() {
    for (let i = 0; i < 5; i++) { render(); await Promise.resolve(); }
    const tree = render();
    const chips = tree.filter(node => node.type === 'TouchableOpacity' && node.props.accessibilityRole === 'radio');
    return {
      texts: tree.filter(node => node.type === 'Text').map(text),
      badges: tree.filter(node => node.type === 'MeetingBadge').map(node => node.props.text),
      links: tree.filter(node => node.type === 'TouchableOpacity' && node.props.accessibilityRole === 'button'),
      chips: chips.map(node => nodes(node.props.children).filter(child => child.type === 'Text').map(text).join('')),
      press(label) { chips.find(node => nodes(node.props.children).some(child => child.type === 'Text' && text(child) === label)).props.onPress(); },
    };
  }
  return { view, requests, opened };
}

test('the report reader keeps the organization, the access flag and where the user takes part', () => {
  const report = reports.readReport({ ...REPORT,
    organizations: [...REPORT.organizations, { organizationId: 0, organizationName: 'Sem id' }, 'texto'],
    memberships: [...REPORT.memberships, { organizationId: 5 }, { organizationId: 6, organizationName: 'Clube', committees: [{ committeeId: 'x' }] }] });
  assert.equal(report.rows[0].organizationName, 'Equipe');
  assert.equal(report.rows[0].organizationId, 1);
  assert.equal(report.rows[0].accessible, true);
  assert.equal(report.rows[1].accessible, false);
  assert.deepEqual(report.organizations.map(item => item.organizationName), ['Atlética', 'Equipe']);
  assert.deepEqual(JSON.parse(JSON.stringify(report.committees[1])), { committeeId: 20, committeeName: 'Jogos', organizationId: 2, organizationName: 'Atlética' });
  assert.deepEqual(report.memberships.map(item => `${item.organizationName}:${item.role}:${item.committees.length}`), ['Equipe:ORG_SUBOWNER:2', 'Grêmio:MEMBER:0', 'Clube::0']);
});

test('a report from a server without the new fields still opens and lists the meetings', () => {
  const old = { totalMeetings: 1, totalMinutes: 0, totalCommittees: 1, missingExit: true,
    rows: [{ meetingId: 7, title: 'Planejamento', committeeId: 10, committeeName: 'Eventos', startsAt: '2026-11-10T14:00:00', enteredAt: '2026-11-10T14:02:00' }],
    committees: [{ committeeId: 10, committeeName: 'Eventos' }] };
  const report = reports.readReport(old);
  assert.equal(report.rows[0].accessible, true);
  assert.equal(report.rows[0].organizationName, '');
  assert.equal(report.organizations.length, 0);
  assert.equal(report.memberships.length, 0);
});

test('the report shows where the user takes part, with the role in each organization and committee', async () => {
  const screen = await mountReport().view();
  assert.ok(screen.texts.includes('ONDE VOCÊ PARTICIPA'));
  assert.ok(screen.texts.includes('Equipe') && screen.texts.includes('Grêmio'));
  assert.deepEqual(screen.badges.slice(0, 2), ['Subdono', 'Membro']);
  assert.ok(screen.texts.includes('Eventos · Presidente'));
  assert.ok(screen.texts.includes('Finanças · Integrante'));
  assert.ok(screen.texts.includes('Você não está em nenhuma comissão desta organização.'));
});

test('who takes part in no approved organization is told so', async () => {
  const screen = await mountReport({ ...REPORT, rows: [], memberships: [] }).view();
  assert.ok(screen.texts.includes('Você ainda não faz parte de nenhuma organização aprovada.'));
});

test('each meeting shows its organization and opens from the list', async () => {
  const report = mountReport();
  const screen = await report.view();
  assert.ok(screen.texts.includes('Equipe · Eventos'));
  assert.ok(screen.texts.includes('Atlética · Jogos'));
  assert.equal(screen.texts.filter(line => line === 'Ver reunião').length, 1);
  assert.equal(screen.links.length, 1);
  screen.links[0].props.onPress();
  assert.deepEqual(report.opened, [7]);
});

test('a meeting of a committee the user left stays in the list and does not open', async () => {
  const screen = await mountReport().view();
  assert.equal(screen.texts.filter(line => line === 'Você não participa mais desta comissão.').length, 1);
  assert.ok(!screen.links.some(node => JSON.stringify(node.props.children).includes('Tabela')));
});

test('the organization filter goes to the server and clears a committee of another organization', async () => {
  const report = mountReport();
  let screen = await report.view();
  assert.deepEqual(screen.chips.slice(-6), ['Todas as suas organizações', 'Atlética', 'Equipe', 'Todas as suas comissões', 'Eventos · Equipe', 'Jogos · Atlética']);
  assert.ok(!report.requests[0].includes('organizationId'));
  screen.press('Eventos · Equipe');
  screen = await report.view();
  assert.ok(report.requests.at(-1).includes('committeeId=10'));
  screen.press('Atlética');
  screen = await report.view();
  assert.ok(report.requests.at(-1).includes('organizationId=2'), report.requests.at(-1));
  assert.ok(!report.requests.at(-1).includes('committeeId'), report.requests.at(-1));
  assert.deepEqual(screen.chips.slice(-2), ['Todas as suas comissões', 'Jogos']);
  // A committee of the chosen organization is kept when the organization is chosen again.
  screen.press('Jogos');
  screen = await report.view();
  screen.press('Atlética');
  await report.view();
  assert.ok(report.requests.at(-1).includes('organizationId=2&committeeId=20'), report.requests.at(-1));
});

function loadLinks(initialUrl, onListen = () => {}) {
  return loadModule('../src/utils/meetingLinks.ts', { 'react-native': { Linking: {
    getInitialURL: async () => initialUrl, addEventListener: (type, handler) => { onListen(handler); return { remove() {} }; } } } });
}

test('a meeting opened from the report waits for the Reuniões screen and warns the one already open', () => {
  const links = loadLinks(null);
  const heard = [];
  let moved = 0;
  const stop = links.onMeetingLink(meetingId => heard.push(meetingId));
  links.openMeeting(42, () => { moved += 1; });
  assert.equal(moved, 1);
  assert.deepEqual(heard, [42]);
  assert.equal(links.takePendingMeeting(), 42);
  assert.equal(links.takePendingMeeting(), null);
  stop();
  links.openMeeting(43, () => {});
  assert.deepEqual(heard, [42]);
  assert.equal(links.takePendingMeeting(), 43);
});

test('the links of the e-mails keep opening the meeting', async () => {
  let handler, moved = 0;
  const links = loadLinks('spotmeet://reunioes/15', value => { handler = value; });
  links.startMeetingLinks(() => { moved += 1; });
  for (let i = 0; i < 3; i++) await Promise.resolve();
  assert.equal(links.takePendingMeeting(), 15);
  handler({ url: 'spotmeet://reunioes/16' });
  assert.equal(moved, 2);
  assert.equal(links.takePendingMeeting(), 16);
  handler({ url: 'https://example.com/reunioes/17' });
  assert.equal(links.takePendingMeeting(), null);
});
