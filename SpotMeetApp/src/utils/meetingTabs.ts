import type { Meeting, MeetingStatus } from './meetings';

/** Parts of the open meeting. Each page of the meeting (list, cancel, vote, minutes) goes back to the tab it belongs to. */
export type MeetingTab = 'details' | 'presence' | 'polls' | 'minutes';

export const TAB_LABELS: Record<MeetingTab, string> = { details: 'Detalhes', presence: 'Presença', polls: 'Votações', minutes: 'Ata' };

// A scheduled or canceled meeting has no votes, and the minutes are written only after the end.
export function meetingTabs(status: MeetingStatus): MeetingTab[] {
  if (status === 'IN_PROGRESS') return ['details', 'presence', 'polls'];
  if (status === 'ENDED') return ['details', 'presence', 'polls', 'minutes'];
  return ['details', 'presence'];
}

export function tabOfPage(page: string): MeetingTab {
  if (page === 'list') return 'presence';
  if (page.startsWith('poll-')) return 'polls';
  if (page.startsWith('minutes-')) return 'minutes';
  return 'details';
}

/** Whether someone besides the viewer registered entry; null while the participants are not loaded. */
export function othersEntered(meeting: Meeting, userId: number | null): boolean | null {
  if (meeting.participants == null) return null;
  return meeting.participants.some(person => person.enteredAt !== null && person.userId !== userId);
}

/** 1 when the minutes wait for the person: the president writes, sends, corrects or answers them; the others approve or reject them.
 *  Minutes nobody else can approve (no other entry, and entries close with the meeting) are not shown as waiting. */
export function pendingMinutes(meeting: Meeting, president: boolean, userId: number | null = null): number {
  if (meeting.status !== 'ENDED') return 0;
  if (!president) return meeting.minutesToAnswer ? 1 : 0;
  if (meeting.minutesToAnswer || meeting.minutesStatus === 'REJECTED') return 1;
  if (meeting.minutesStatus !== null && meeting.minutesStatus !== 'DRAFT') return 0;
  return othersEntered(meeting, userId) === false ? 0 : 1;
}
