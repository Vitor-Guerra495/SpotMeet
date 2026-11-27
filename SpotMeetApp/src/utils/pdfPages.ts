import { HELP_PROFILES, PROFILE_HINTS, PROFILE_LABELS, relatedTopics, visibleTopics, type HelpAccess } from './helpTopics';
import { formatTime, meetingDates, meetingTimes, type Meeting } from './meetings';
import { CHOICE_LABELS, percentages, resultDetail, resultTitle, type Poll, type VoteChoice } from './polls';

/**
 * HTML of the PDFs the app exports: the votes of a meeting and the user manual.
 * Each one carries only what the person already sees on the screen; utils/pdfExport turns the HTML into the file.
 */

const CSS = `
  @page { margin: 28px 32px; }
  body { font-family: Helvetica, Arial, sans-serif; font-size: 12px; line-height: 1.45; color: #1A1A1A; }
  .brand { color: #5C6BC0; font-weight: 700; font-size: 13px; letter-spacing: 0.5px; margin: 0; }
  h1 { font-size: 22px; margin: 4px 0 2px; }
  h2 { font-size: 16px; margin: 22px 0 4px; color: #3949AB; }
  h3 { font-size: 13px; margin: 14px 0 4px; }
  p { margin: 4px 0; }
  .sub, .meta, .foot { color: #555555; }
  .tags { font-size: 11px; font-weight: 700; color: #555555; text-transform: uppercase; letter-spacing: 0.5px; }
  .result { font-size: 14px; font-weight: 700; }
  .note { border-left: 3px solid #5C6BC0; background: #EBEDF7; padding: 6px 10px; margin: 8px 0; }
  section { border-top: 1px solid #DDDDDD; margin-top: 16px; page-break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0; }
  th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #E5E5E5; vertical-align: top; }
  th { font-size: 11px; color: #555555; }
  ol { margin: 4px 0; padding-left: 20px; }
  .foot { margin-top: 24px; font-size: 10px; }
`;

const pad = (value: number) => String(value).padStart(2, '0');
const plural = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** "27/11/2026 às 05:40", written at the end of each PDF. */
export function generatedAt(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Page shared by the PDFs: the SpotMeet name, the title, a subtitle, the body already in HTML and when it was generated. */
export function pdfPage(title: string, subtitle: string, body: string, date: Date): string {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${CSS}</style></head><body>`
    + `<p class="brand">SpotMeet</p><h1>${escapeHtml(title)}</h1><p class="sub">${escapeHtml(subtitle)}</p>${body}`
    + `<p class="foot">Gerado pelo SpotMeet em ${generatedAt(date)}.</p></body></html>`;
}

const CHOICES: VoteChoice[] = ['YES', 'NO', 'ABSTAIN'];

function pollSection(poll: Poll, index: number, president: boolean): string {
  const parts: string[] = [];
  const tags = [poll.closed ? 'Encerrada' : 'Aberta', poll.secret ? 'Secreta' : 'Nominal'];
  parts.push(`<h2>${index + 1}. ${escapeHtml(poll.question)}</h2><p class="tags">${tags.join(' · ')}</p>`);
  if (poll.description) parts.push(`<p>${escapeHtml(poll.description)}</p>`);
  const meta = [`Aberta por ${escapeHtml(poll.openedByName)} às ${formatTime(poll.openedAt)}.`];
  if (poll.closed) {
    meta.push(poll.closedAutomatically ? `Encerrada automaticamente às ${formatTime(poll.closedAt)}, no fim da reunião.`
      : `Encerrada por ${escapeHtml(poll.closedByName ?? '')} às ${formatTime(poll.closedAt)}.`);
    if (poll.totalVotes) meta.push(`Votaram ${poll.totalVotes} de ${poll.eligible}.`);
  } else if (president || poll.showPartialResult) meta.push(`${poll.totalVotes} de ${poll.eligible} votaram até agora.`);
  parts.push(`<p class="meta">${meta.join(' ')}</p>`);
  if (poll.closed) parts.push(`<p class="result">${escapeHtml(resultTitle(poll))}</p><p>${escapeHtml(resultDetail(poll))}</p>`);
  else parts.push('<p class="result">Em andamento</p><p>A votação ainda estava aberta quando o PDF foi gerado.</p>');
  if (poll.yes !== null && poll.result !== 'NO_VOTES') {
    const counts = [poll.yes ?? 0, poll.no ?? 0, poll.abstain ?? 0];
    const shares = percentages(counts);
    parts.push(`<table><tr><th>Opção</th><th>Votos</th><th>Porcentagem</th></tr>${CHOICES.map((choice, i) =>
      `<tr><td>${CHOICE_LABELS[choice]}</td><td>${counts[i]}</td><td>${shares[i]}%</td></tr>`).join('')}</table>`);
  }
  if (poll.secret) parts.push('<p class="meta">Votação secreta: o resultado não mostra quem votou em quê.</p>');
  if (poll.votes && poll.votes.length) {
    parts.push(`<h3>${poll.closed ? 'Quem votou em quê' : 'Quem votou'} (${poll.votes.length})</h3><table><tr><th>Nome</th><th>Voto</th><th>Justificativa</th></tr>`
      + poll.votes.map(vote => `<tr><td>${escapeHtml(vote.userName)}</td><td>${CHOICE_LABELS[vote.choice]}</td><td>${escapeHtml(vote.justification ?? '')}</td></tr>`).join('')
      + '</table>');
  }
  if (poll.notVoted && poll.notVoted.length) {
    parts.push(`<h3>${poll.closed ? 'Não votaram' : 'Faltam votar'} (${poll.notVoted.length})</h3>`
      + `<p>${poll.notVoted.map(person => escapeHtml(person.userName)).join(', ')}</p>`);
  }
  return `<section>${parts.join('')}</section>`;
}

/**
 * Votes of the meeting, in the order they were opened. Counts and names appear only when the server sent them to this person,
 * and the person's own vote in a secret vote is left out, because the file can be sent to others.
 */
export function pollsPdf(meeting: Meeting, polls: Poll[], president: boolean, date: Date): string {
  const subtitle = `${meeting.title} · ${meeting.committeeName} · ${meetingDates(meeting)} · ${meetingTimes(meeting)}`;
  const intro = `<p class="meta">${plural(polls.length, 'votação', 'votações')} nesta reunião.</p>`;
  return pdfPage('Votações da reunião', subtitle, intro + polls.map((poll, index) => pollSection(poll, index, president)).join(''), date);
}

/** The user manual with the same parts and topics the Ajuda shows to this person. */
export function manualPdf(access: HelpAccess, date: Date): string {
  const visible = visibleTopics(access);
  const profiles = HELP_PROFILES.filter(profile => visible.some(topic => topic.profile === profile));
  const body = profiles.map(profile => `<h2>${PROFILE_LABELS[profile]}</h2><p class="sub">${PROFILE_HINTS[profile]}</p>`
    + visible.filter(topic => topic.profile === profile).map(topic => {
      const related = relatedTopics(topic, access).map(item => escapeHtml(item.title));
      return `<section><h3>${escapeHtml(topic.title)}</h3><p>${escapeHtml(topic.summary)}</p>`
        + `<ol>${topic.steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`
        + (topic.note ? `<div class="note"><b>${escapeHtml(topic.note.title)}</b><br>${escapeHtml(topic.note.text)}</div>` : '')
        + (related.length ? `<p class="meta">Veja também: ${related.join('; ')}.</p>` : '') + '</section>';
    }).join('')).join('');
  const subtitle = `Tópicos do seu perfil: ${profiles.map(profile => PROFILE_LABELS[profile]).join(', ')}.`;
  return pdfPage('Manual do SpotMeet', subtitle, body, date);
}
