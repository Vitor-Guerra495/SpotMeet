import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModule } from './helpers/screen-harness.mjs';

const tabs = loadModule('../src/utils/meetingTabs.ts');
const plain = value => JSON.parse(JSON.stringify(value));
const ended = (minutesStatus, minutesToAnswer = false) => ({ status: 'ENDED', minutesStatus, minutesToAnswer });

test('each situation of the meeting shows only the tabs that make sense', () => {
  assert.deepEqual(plain(tabs.meetingTabs('SCHEDULED')), ['details', 'presence']);
  assert.deepEqual(plain(tabs.meetingTabs('CANCELED')), ['details', 'presence']);
  assert.deepEqual(plain(tabs.meetingTabs('IN_PROGRESS')), ['details', 'presence', 'polls']);
  assert.deepEqual(plain(tabs.meetingTabs('ENDED')), ['details', 'presence', 'polls', 'minutes']);
  assert.deepEqual(plain(Object.values(tabs.TAB_LABELS)), ['Detalhes', 'Presença', 'Votações', 'Ata']);
});

test('each page of the meeting goes back to the tab it was opened from', () => {
  assert.equal(tabs.tabOfPage('cancel'), 'details');
  assert.equal(tabs.tabOfPage('list'), 'presence');
  assert.equal(tabs.tabOfPage('poll-open'), 'polls');
  assert.equal(tabs.tabOfPage('poll-12'), 'polls');
  assert.equal(tabs.tabOfPage('minutes-read'), 'minutes');
  assert.equal(tabs.tabOfPage('minutes-write'), 'minutes');
  assert.equal(tabs.tabOfPage('detail'), 'details');
});

test('the Ata tab counts the minutes that wait for the person', () => {
  assert.equal(tabs.pendingMinutes(ended(null), true), 1);
  assert.equal(tabs.pendingMinutes(ended('DRAFT'), true), 1);
  assert.equal(tabs.pendingMinutes(ended('REJECTED'), true), 1);
  assert.equal(tabs.pendingMinutes(ended('IN_APPROVAL'), true), 0);
  assert.equal(tabs.pendingMinutes(ended('APPROVED'), true), 0);
  assert.equal(tabs.pendingMinutes(ended('IN_APPROVAL', true), false), 1);
  assert.equal(tabs.pendingMinutes(ended('IN_APPROVAL', false), false), 0);
  assert.equal(tabs.pendingMinutes(ended(null), false), 0);
  assert.equal(tabs.pendingMinutes({ status: 'IN_PROGRESS', minutesStatus: null, minutesToAnswer: false }, true), 0);
});

test('minutes nobody else can approve do not wait for the president', () => {
  const person = (userId, enteredAt) => ({ userId, enteredAt, response: 'ACCEPTED' });
  const meeting = (minutesStatus, participants) => ({ ...ended(minutesStatus), participants });
  // Only the president (user 1) entered: entries close with the meeting, so nobody will ever approve these minutes.
  assert.equal(tabs.othersEntered(meeting(null, [person(1, '2026-11-27T10:00:00'), person(2, null)]), 1), false);
  assert.equal(tabs.pendingMinutes(meeting(null, [person(1, '2026-11-27T10:00:00'), person(2, null)]), true, 1), 0);
  assert.equal(tabs.pendingMinutes(meeting('DRAFT', [person(2, null)]), true, 1), 0);
  assert.equal(tabs.pendingMinutes(meeting(null, [person(1, null), person(2, '2026-11-27T10:05:00')]), true, 1), 1);
  // While the participants are loading the tab keeps the mark, as before.
  assert.equal(tabs.othersEntered(meeting(null, null), 1), null);
  assert.equal(tabs.pendingMinutes(meeting(null, null), true, 1), 1);
  assert.equal(tabs.pendingMinutes(meeting('REJECTED', [person(2, null)]), true, 1), 1);
});

test('the confirmation of entry for everyone says who stays out', () => {
  const meetings = loadModule('../src/utils/meetings.ts');
  const person = (userId, response, enteredAt = null) => ({ userId, response, enteredAt });
  const meeting = participants => ({ participants });
  assert.equal(meetings.entryAllMessage(meeting([person(1, 'ACCEPTED'), person(2, 'ACCEPTED')])),
    'Registrar agora a entrada de 2 pessoas que aceitaram o convite e ainda não entraram?');
  assert.equal(meetings.entryAllMessage(meeting([person(1, 'ACCEPTED'), person(2, 'ACCEPTED'), person(3, 'PENDING')])),
    'Registrar agora a entrada de 2 pessoas que aceitaram o convite e ainda não entraram? Ficam de fora 1 pessoa que não respondeu ao convite: '
    + 'se estiverem na reunião, registre a entrada na lista de convidados, uma por uma.');
  assert.equal(meetings.entryAllMessage(meeting([person(1, 'ACCEPTED', '2026-11-27T10:00:00'), person(2, 'PENDING'), person(3, 'PENDING'), person(4, 'DECLINED')])),
    'Todos que aceitaram o convite já têm a entrada registrada. Ficam de fora 2 pessoas que não responderam ao convite e 1 pessoa que recusou: '
    + 'se estiverem na reunião, registre a entrada na lista de convidados, uma por uma.');
  assert.equal(meetings.entryAllMessage(meeting([person(1, 'ACCEPTED')])),
    'Registrar agora a entrada de 1 pessoa que aceitou o convite e ainda não entrou?');
});
