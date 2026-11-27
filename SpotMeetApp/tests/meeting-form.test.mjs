import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

// The form reads the clock; every test runs on 25/11/2026 at 15:00.
const NOW = new Date(2026, 10, 25, 15, 0).getTime();
class FixedDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super(NOW); }
  static now() { return NOW; }
}
const clock = { Date: FixedDate };
const meetings = loadModule('../src/utils/meetings.ts', {}, clock);
const MEMBERS = [{ userId: 1, userName: 'Ana Lima', role: 'COMMITTEE_ADMIN' }, { userId: 2, userName: 'Bruno Reis', role: 'MEMBER' }];

// Renders the real form with simulated hooks and UI, and returns how to change its dates and press its button.
async function renderForm(meeting = null) {
  const state = [], effects = [], confirmations = [], submitted = [];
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
      if (!effects[index] || dependencies.some((value, i) => value !== effects[index][i])) { effects[index] = dependencies; pending.push(callback); }
    },
  };
  const values = { title: 'Planejamento', location: '', link: '', agenda: '' };
  const component = loadModule('../src/components/meetings/MeetingForm.tsx', {
    react, 'react-native': { ActivityIndicator: 'ActivityIndicator', Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View' },
    'react-hook-form': { useForm: () => ({ control: {}, handleSubmit: (valid, invalid) => () => valid(values) }), Controller: 'Controller' },
    '@react-native-vector-icons/ionicons': { Ionicons: 'Icon' },
    'expo-document-picker': { getDocumentAsync: async () => ({ canceled: true }) },
    '../../context/AuthContext': { useAuth: () => ({ token: 'test-session' }) },
    '../../config/api': { API_BASE_URL: 'https://api.example.com' },
    '../../utils/confirmation': { requestConfirmation: request => confirmations.push(request) },
    '../forms/FormField': { __esModule: true, default: 'FormField' },
    '../forms/FormButton': { __esModule: true, default: 'FormButton' },
    '../forms/FormScrollView': { __esModule: true, default: 'FormScrollView' },
    './DateTimeField': { __esModule: true, default: 'DateTimeField', PickerField: 'PickerField' },
    './FrequencySheet': { __esModule: true, default: 'FrequencySheet' },
    './InviteesSheet': { __esModule: true, default: 'InviteesSheet' },
    './meetingStyles': { useMeetingStyles: () => ({ colors: {}, styles: {} }) },
    '../../utils/meetings': meetings,
  }, { ...clock, fetch: async () => ({ ok: true, json: async () => MEMBERS }) }).default;
  const props = { committees: [{ committeeId: 1, committeeName: 'Comissão' }], meeting, busy: false, error: '',
    onSubmit: payload => submitted.push(payload), onCancel() {} };
  function render() {
    cursor = 0;
    const tree = component(props);
    const queue = pending; pending = []; queue.forEach(effect => effect());
    return tree;
  }
  // The footer with the button is a prop of the scroll view, so props are searched as well as children.
  function nodes(value, out = []) {
    if (Array.isArray(value)) { value.forEach(child => nodes(child, out)); return out; }
    if (value && typeof value === 'object' && value.props) {
      out.push(value);
      Object.values(value.props).forEach(prop => { if (prop && typeof prop === 'object') nodes(prop, out); });
    }
    return out;
  }
  for (let i = 0; i < 5; i++) { render(); await Promise.resolve(); }
  const field = label => nodes(render()).find(node => node.type === 'DateTimeField' && node.props.label === label).props;
  return {
    confirmations, submitted,
    time(label, hour, minute) { const { value, onChange } = field(label); onChange(new Date(value.getFullYear(), value.getMonth(), value.getDate(), hour, minute)); },
    day(label, date) { field(label).onChange(date); },
    allDay() { nodes(render()).find(node => node.props.accessibilityRole === 'checkbox').props.onPress(); },
    press(label) { nodes(render()).find(node => node.type === 'FormButton' && node.props.label === label).props.onPress(); },
  };
}

test('an end time picked before the start asks before scheduling a meeting of almost a day', async () => {
  const form = await renderForm();
  form.time('Término', 15, 7);
  form.time('Início', 15, 2);
  form.press('Agendar reunião');
  assert.equal(form.submitted.length, 0);
  assert.equal(form.confirmations.length, 1);
  const [request] = form.confirmations;
  assert.equal(request.message, 'A reunião começa quarta, 25 de novembro, às 15:02, e termina quinta, 26 de novembro, às 14:09 (23 h 07 min). Agendar assim?');
  assert.equal(request.confirmText, 'Agendar');
  assert.equal(request.cancelText, 'Corrigir');
});

test('choosing Corrigir sends nothing and Agendar sends the meeting once', async () => {
  const form = await renderForm();
  form.time('Término', 15, 7);
  form.time('Início', 15, 2);
  form.press('Agendar reunião');
  form.confirmations[0].onClosed?.();
  assert.equal(form.submitted.length, 0);
  form.press('Agendar reunião');
  await form.confirmations[1].onConfirm();
  assert.equal(form.submitted.length, 1);
  assert.equal(form.submitted[0].body.startsAt, '2026-11-25T15:02:00');
  assert.equal(form.submitted[0].body.endsAt, '2026-11-26T14:09:00');
});

test('a meeting that ends on the same day is scheduled without asking', async () => {
  const form = await renderForm();
  form.time('Início', 15, 2);
  form.time('Término', 15, 7);
  form.press('Agendar reunião');
  assert.equal(form.confirmations.length, 0);
  assert.equal(form.submitted.length, 1);
  assert.equal(form.submitted[0].body.endsAt, '2026-11-25T15:07:00');
});

test('an all-day meeting of several days is scheduled without asking', async () => {
  const form = await renderForm();
  form.allDay();
  form.day('Data final', new FixedDate(2026, 10, 27));
  form.press('Agendar reunião');
  assert.equal(form.confirmations.length, 0);
  assert.equal(form.submitted.length, 1);
  assert.equal(form.submitted[0].body.endsAt, '2026-11-27T23:59:00');
});

test('editing a meeting that ends on another day asks before saving', async () => {
  const form = await renderForm({ id: 9, committeeId: 1, committeeName: 'Comissão', title: 'Planejamento', agenda: null, modality: 'IN_PERSON',
    location: null, link: null, priority: 'MEDIUM', attachment: null, participants: [], recurrence: null, seriesId: null, status: 'SCHEDULED',
    allDay: false, startsAt: '2026-11-25T16:00:00', endsAt: '2026-11-26T15:00:00' });
  form.press('Salvar alterações');
  assert.equal(form.submitted.length, 0);
  assert.equal(form.confirmations[0].confirmText, 'Salvar');
  assert.match(form.confirmations[0].message, /\(23 h 00 min\)\. Salvar assim\?$/);
});
