import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@react-native-vector-icons/ionicons';
import FormField from '../forms/FormField';
import FormButton from '../forms/FormButton';
import { MeetingAction, MeetingBadge, useMeetingStyles } from './meetingStyles';
import { MeetingHeader } from './MeetingParts';
import PdfButton from '../ui/PdfButton';
import { showAlert as alert, confirmAction } from '../../utils/alerts';
import { apiRequest } from '../../utils/apiRequest';
import { notifySync } from '../../utils/syncBus';
import { formatTime, type Meeting } from '../../utils/meetings';
import { pollsPdf } from '../../utils/pdfPages';
import { pdfFileName } from '../../utils/pdfExport';
import {
  CHOICE_LABELS, MAX_DESCRIPTION, MAX_JUSTIFICATION, MAX_QUESTION, pendingPolls, percentages, readPolls, resultDetail, resultShort, resultTitle,
  type Poll, type VoteChoice,
} from '../../utils/polls';

/** 'poll-open' opens a new vote; 'poll-12' shows the vote with id 12. */
export type PollPage = 'card' | 'poll-open' | `poll-${number}`;

interface Props {
  meeting: Meeting;
  president: boolean;
  userId: number | null;
  token: string | null;
  page: PollPage;
  onPage: (page: PollPage) => void;
  onChanged: () => void;
  /** Receives, on the card, how many open votes wait for the person. */
  onPending?: (count: number) => void;
}

export function pollTitle(page: PollPage): string {
  return page === 'poll-open' ? 'Abrir votação' : 'Votação';
}

const CHOICES: VoteChoice[] = ['YES', 'NO', 'ABSTAIN'];
const plural = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/**
 * Votes of the meeting: the "Votações" card of the detail and the pages to open, vote and see the result.
 * The president opens and closes and chooses the options (secret vote, vote change, partial result); people inside the meeting
 * (entry and no exit) vote; the result appears for everyone after the vote closes. Counts and names are shown only when the server sends them.
 */
export default function MeetingPolls({ meeting, president, userId, token, page, onPage, onChanged, onPending }: Props) {
  const { colors, styles } = useMeetingStyles();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [description, setDescription] = useState('');
  const [questionError, setQuestionError] = useState('');
  const [secret, setSecret] = useState(false);
  const [allowChange, setAllowChange] = useState(false);
  const [partial, setPartial] = useState(false);
  const [choice, setChoice] = useState<VoteChoice | null>(null);
  const [justification, setJustification] = useState('');
  const busyRef = useRef(false);
  const visible = meeting.status === 'IN_PROGRESS' || meeting.status === 'ENDED';

  // Follows the refresh of the detail, which gives the president the live count.
  useEffect(() => {
    let current = true;
    if (!visible) return undefined;
    void apiRequest(token, `/meetings/${meeting.id}/polls`).then(result => {
      if (!current) return;
      if (!result.ok) { setLoadFailed(true); return; }
      try { setPolls(readPolls(result.data)); setLoadFailed(false); } catch { setLoadFailed(true); }
    });
    return () => { current = false; };
  }, [meeting, token, visible]);

  useEffect(() => { if (page === 'card' && polls) onPending?.(pendingPolls(polls, president)); }, [polls, page, president]);

  if (!visible) return null;

  const send = async (path: string, body: unknown, title: string, message: string): Promise<Poll[] | null> => {
    if (busyRef.current) return null;
    busyRef.current = true; setBusy(true); setError('');
    try {
      const result = await apiRequest(token, path, 'POST', body);
      if (!result.ok) { setError(result.error); return null; }
      const next = readPolls(result.data);
      setPolls(next);
      alert(title, message);
      notifySync('MEETINGS_MUTATED');
      onChanged();
      return next;
    } catch { setError('Não foi possível concluir a operação. Tente novamente.'); return null; }
    finally { busyRef.current = false; setBusy(false); }
  };

  const live = meeting.status === 'IN_PROGRESS';
  const presentCount = (meeting.participants ?? []).filter(person => person.enteredAt && !person.leftAt).length;
  const leftMeeting = (meeting.participants ?? []).some(person => person.userId === userId && person.enteredAt && person.leftAt);
  const errorLine = error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null;
  const choiceColor = (value: VoteChoice) => value === 'YES' ? colors.success : value === 'NO' ? colors.danger : colors.subtext;
  const resultColor = (poll: Poll) => poll.result === 'APPROVED' ? colors.success : poll.result === 'REJECTED' ? colors.danger : colors.warning;

  if (page === 'card') {
    if (!polls) return loadFailed ? <Text style={styles.error}>Não foi possível carregar as votações. O aplicativo tenta de novo em alguns segundos.</Text>
      : <ActivityIndicator color={colors.primary} accessibilityLabel="Carregando votações" />;
    const list = polls;
    return <View style={styles.card}>
      <Text style={styles.cardTitle}>Votações</Text>
      {!list.length && <Text style={styles.subtitle}>{!live ? 'Nenhuma votação foi aberta nesta reunião.'
        : president ? 'Nenhuma votação aberta nesta reunião.' : 'Nenhuma votação aberta. Quando o presidente abrir uma, ela aparece aqui.'}</Text>}
      {list.map(poll => <View key={poll.id} style={styles.personRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Abrir votação ${poll.question}`} onPress={() => { setError(''); setChoice(null); setJustification(''); onPage(`poll-${poll.id}`); }}>
          <View style={styles.row}>
            <Text style={[styles.optionText, styles.flex]}>{poll.question}</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.subtext} />
          </View>
          <View style={[styles.badges, { alignItems: 'center' }]}>
            <MeetingBadge text={poll.closed ? 'Encerrada' : 'Aberta'} color={poll.closed ? colors.subtext : colors.success} />
            {poll.secret && <MeetingBadge text="Secreta" color={colors.subtext} icon="eye-off-outline" />}
            <Text style={styles.subtitle}>{poll.closed ? resultShort(poll) : president ? `${poll.totalVotes} de ${poll.eligible} votaram`
              : poll.myVote ? '' : poll.canVote ? 'Você ainda não votou.' : leftMeeting ? 'Você registrou saída e não vota mais.' : 'Só quem registrou entrada vota.'}</Text>
          </View>
          {poll.myVote ? <Text style={styles.hint}>Seu voto: {CHOICE_LABELS[poll.myVote.choice]}</Text> : null}
        </TouchableOpacity>
        {poll.canVote && !poll.myVote && !president && <MeetingAction label="Votar Agora" icon="hand-left-outline" filled onPress={() => { setChoice(null); setJustification(''); onPage(`poll-${poll.id}`); }} />}
      </View>)}
      {president && live && <View style={{ marginTop: 8 }}><MeetingAction label="Abrir Votação" icon="add-circle-outline"
        onPress={() => { setQuestion(''); setDescription(''); setQuestionError(''); setSecret(false); setAllowChange(false); setPartial(false); setError(''); onPage('poll-open'); }} /></View>}
      {list.length > 0 && <View style={{ marginTop: 8 }}>
        <PdfButton label="Exportar Votações em PDF" fileName={pdfFileName(`Votações - ${meeting.title}`)} html={() => pollsPdf(meeting, list, president, new Date())} />
      </View>}
    </View>;
  }

  if (page === 'poll-open') {
    const openPoll = async () => {
      if (!question.trim()) { setQuestionError('Escreva a pergunta da votação.'); return; }
      const options = { secret, allowVoteChange: allowChange, showPartialResult: partial && !secret };
      const next = await send(`/meetings/${meeting.id}/polls`, { question, description: description.trim() || null, ...options }, 'Votação aberta',
        'As pessoas presentes na reunião já podem votar.');
      if (next && next.length) onPage(`poll-${next[next.length - 1].id}`);
    };
    const option = (value: boolean, label: string, hint: string, onChange: (next: boolean) => void, locked = false) => <View style={{ marginBottom: 4 }}>
      <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: value, disabled: busy || locked || !live }}
        disabled={busy || locked || !live} style={[styles.row, { minHeight: 48 }, locked && { opacity: 0.5 }]} onPress={() => onChange(!value)}>
        <Ionicons name={value ? 'checkbox' : 'square-outline'} size={26} color={value ? colors.primary : colors.subtext} />
        <Text style={[styles.optionText, styles.flex]}>{label}</Text>
      </TouchableOpacity>
      <Text style={[styles.hint, { marginTop: 0 }]}>{hint}</Text>
    </View>;
    return <View>
      <MeetingHeader meeting={meeting}>
        <View style={styles.badges}><MeetingBadge text={live ? 'Em andamento' : 'Encerrada'} color={live ? colors.success : colors.subtext} icon="radio-button-on" /></View>
      </MeetingHeader>
      {!live && <View style={[styles.notice, styles.noticeWarning, { marginBottom: 14 }]}>
        <Ionicons name="warning" size={22} color={colors.warning} />
        <View style={styles.flex}><Text style={styles.cardTitle}>A reunião terminou.</Text>
          <Text style={styles.infoText}>Só é possível abrir uma votação com a reunião em andamento.</Text></View>
      </View>}
      <FormField label="Pergunta" required placeholder="Ex: Aprovar o orçamento de dezembro?" value={question} maxLength={MAX_QUESTION} showCount editable={!busy && live}
        error={questionError} onChangeText={value => { setQuestion(value); setQuestionError(''); }} />
      <FormField label="Descrição (opcional)" placeholder="Ex: Detalhes que ajudam a decidir." value={description} maxLength={MAX_DESCRIPTION} showCount multiline editable={!busy && live}
        onChangeText={setDescription} style={{ minHeight: 80, textAlignVertical: 'top', paddingTop: 12 }} />
      <Text style={styles.sectionLabel}>OPÇÕES DA VOTAÇÃO</Text>
      {option(secret, 'Votação secreta', 'Ninguém vê quem votou em quê, nem você. A contagem só aparece no encerramento, e a abstenção não tem justificativa.',
        value => { setSecret(value); if (value) setPartial(false); })}
      {option(allowChange, 'Permitir trocar o voto', 'Enquanto a votação estiver aberta, quem está na reunião pode trocar o voto.', setAllowChange)}
      {option(partial && !secret, 'Mostrar resultado parcial', secret ? 'A votação secreta não mostra resultado parcial.'
        : 'Durante a votação, todos veem a contagem, sem os nomes. Quem votou em quê aparece no encerramento.', setPartial, secret)}
      <View style={[styles.notice, { marginTop: 8, marginBottom: 14 }]}>
        <Ionicons name="information-circle-outline" size={22} color={colors.primary} />
        <View style={styles.flex}><Text style={styles.infoText}>Votam as pessoas que registraram entrada e ainda não registraram saída. {secret ? 'O voto é secreto' : 'O voto é nominal'}
          {allowChange ? ' e pode ser trocado enquanto a votação estiver aberta.' : ' e não pode ser trocado.'}</Text>
          <Text style={styles.hint}>{plural(presentCount, 'pessoa pode', 'pessoas podem')} votar agora.{secret ? '' : ' Quem se abster pode explicar o motivo, se quiser.'}</Text></View>
      </View>
      {errorLine}
      <FormButton label="Abrir Votação" icon="add-circle-outline" loading={busy} disabled={!live} onPress={openPoll} />
      <FormButton label="Cancelar" secondary disabled={busy} onPress={() => onPage('card')} />
    </View>;
  }

  if (!polls) return <ActivityIndicator color={colors.primary} accessibilityLabel="Carregando a votação" />;
  const poll = polls.find(item => `poll-${item.id}` === page);
  if (!poll) return <Text style={styles.subtitle}>Esta votação não foi encontrada.</Text>;

  const counts = [poll.yes ?? 0, poll.no ?? 0, poll.abstain ?? 0];
  const shares = percentages(counts);
  const bars = (label: string) => <>
    <Text style={styles.sectionLabel}>{label}</Text>
    {CHOICES.map((value, index) => <View key={value} style={{ marginBottom: 10 }}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.infoText}>{CHOICE_LABELS[value]}</Text>
        <Text style={styles.subtitle}>{counts[index]} · {shares[index]}%</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.inputBg, overflow: 'hidden', marginTop: 4 }}>
        <View style={{ width: `${shares[index]}%`, height: 8, backgroundColor: choiceColor(value) }} />
      </View>
    </View>)}
  </>;
  const voteRows = (label: string) => poll.votes && poll.votes.length ? <>
    <Text style={styles.sectionLabel}>{label} ({poll.votes.length})</Text>
    {poll.votes.map(vote => <View key={vote.userId} style={styles.personRow}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={[styles.optionText, styles.flex]} numberOfLines={1}>{vote.userName}{vote.userId === userId ? ' (você)' : ''}</Text>
        <MeetingBadge text={CHOICE_LABELS[vote.choice]} color={choiceColor(vote.choice)} />
      </View>
      {vote.justification ? <Text style={styles.hint}>Justificativa: {vote.justification}</Text> : null}
    </View>)}
  </> : null;
  const missing = (label: string, badge: string) => poll.notVoted && poll.notVoted.length ? <>
    <Text style={[styles.sectionLabel, { marginTop: 14 }]}>{label} ({poll.notVoted.length})</Text>
    {poll.notVoted.map(person => <View key={person.userId} style={[styles.personRow, styles.row, { justifyContent: 'space-between' }]}>
      <Text style={[styles.optionText, styles.flex]} numberOfLines={1}>{person.userName}</Text><MeetingBadge text={badge} color={colors.subtext} />
    </View>)}
  </> : null;
  const heading = <>
    <View style={[styles.badges, { marginTop: 0 }]}><MeetingBadge text={poll.closed ? 'Encerrada' : 'Aberta'} color={poll.closed ? colors.subtext : colors.success} />
      {poll.secret && <MeetingBadge text="Secreta" color={colors.subtext} icon="eye-off-outline" />}</View>
    <Text style={[styles.sheetTitle, { marginTop: 10 }]}>{poll.question}</Text>
    {poll.description ? <Text style={[styles.infoText, { marginTop: 4 }]}>{poll.description}</Text> : null}
  </>;

  if (poll.closed) {
    const by = poll.closedAutomatically ? `Aberta por ${poll.openedByName} às ${formatTime(poll.openedAt)}.`
      : poll.totalVotes ? `Encerrada por ${poll.closedByName} às ${formatTime(poll.closedAt)}.` : `Encerrada por ${poll.closedByName} às ${formatTime(poll.closedAt)}. Ninguém votou.`;
    return <View>
      {heading}
      <Text style={[styles.hint, { marginBottom: 4 }]}>{by}{poll.totalVotes ? ` Votaram ${poll.totalVotes} de ${poll.eligible}.` : ''}</Text>
      {poll.closedAutomatically && <Text style={[styles.hint, { marginTop: 0 }]}>Encerrada automaticamente às {formatTime(poll.closedAt)}, no fim da reunião.</Text>}
      <View style={[styles.card, { marginTop: 10, borderColor: resultColor(poll) }]}>
        <Text style={[styles.cardTitle, { fontSize: 18 }]}>{resultTitle(poll)}</Text>
        <Text style={styles.infoText}>{resultDetail(poll)}</Text>
        {poll.myVote ? <Text style={styles.hint}>Seu voto: {CHOICE_LABELS[poll.myVote.choice]}</Text> : null}
      </View>
      {poll.result !== 'NO_VOTES' && bars('RESULTADO')}
      {poll.secret && <Text style={styles.hint}>Votação secreta: o resultado não mostra quem votou em quê.</Text>}
      {voteRows('QUEM VOTOU EM QUÊ')}
      {missing('NÃO VOTARAM', 'Não votou')}
    </View>;
  }

  const explained = choice === 'ABSTAIN' && !poll.secret;
  const changing = poll.myVote !== null;
  const unchanged = changing && choice === poll.myVote?.choice && (!explained || justification.trim() === (poll.myVote?.justification ?? ''));
  const vote = () => {
    if (!choice || unchanged) return;
    const label = CHOICE_LABELS[choice];
    const note = explained && justification.trim() ? `\n\nSua justificativa: ${justification.trim()}` : '';
    const keep = poll.allowVoteChange ? 'Você pode trocar enquanto a votação estiver aberta.' : 'Não será possível trocar.';
    const done = choice === 'ABSTAIN' ? (changing ? 'Agora você se abstém.' : 'Você se absteve.') : (changing ? `Agora o seu voto é ${label}.` : `Você votou ${label}.`);
    confirmAction(changing ? 'Trocar voto' : 'Confirmar voto', changing ? `Trocar o seu voto para ${label}?${note}` : `Confirmar voto: ${label}? ${keep}${note}`, async () => {
      const sent = await send(`/meetings/${meeting.id}/polls/${poll.id}/vote`, { choice, justification: explained ? justification.trim() || null : null },
        changing ? 'Voto trocado' : 'Voto registrado', done);
      if (sent) { setChoice(null); setJustification(''); }
    });
  };
  // Choosing again the abstention already given starts from its justification, so it is not erased by accident.
  const pick = (value: VoteChoice) => {
    setChoice(value);
    if (value === 'ABSTAIN' && poll.myVote?.choice === 'ABSTAIN' && !justification) setJustification(poll.myVote.justification ?? '');
  };
  const who = president ? 'você encerrar' : 'o presidente encerrar';
  const resultHint = poll.secret ? `O resultado aparece para todos quando ${who} a votação ou quando a reunião terminar, sem mostrar quem votou em quê.`
    : poll.showPartialResult ? `Os números já aparecem para todos. Quem votou em quê aparece quando ${who} a votação ou quando a reunião terminar.`
    : `O resultado aparece para todos quando ${who} a votação ou quando a reunião terminar.`;
  const myVoteCard = poll.myVote && <View style={[styles.card, { borderColor: colors.primary }]}>
    <Text style={styles.cardTitle}>Seu voto: {CHOICE_LABELS[poll.myVote.choice]}</Text>
    <Text style={styles.subtitle}>Registrado às {formatTime(poll.myVote.votedAt)}{poll.secret ? '. Só você vê o seu voto.' : ', com o seu nome.'}</Text>
    {poll.myVote.justification ? <Text style={styles.hint}>Justificativa: {poll.myVote.justification}</Text> : null}
    {!president && <Text style={[styles.infoText, { marginTop: 8 }]}>Aguardando o encerramento.</Text>}
  </View>;
  const closePoll = () => {
    const left = Math.max(0, poll.eligible - poll.totalVotes);
    const situation = left ? `${plural(left, 'pessoa ainda não votou', 'pessoas ainda não votaram')}. ` : poll.totalVotes ? 'Todos já votaram. ' : 'Ninguém votou. ';
    confirmAction('Encerrar a votação?', `${situation}Depois de encerrada, ninguém mais vota e o resultado aparece para todos.`,
      () => void send(`/meetings/${meeting.id}/polls/${poll.id}/close`, undefined, 'Votação encerrada', 'O resultado já aparece para todos.'));
  };

  return <View>
    {heading}
    <Text style={[styles.hint, { marginBottom: 10 }]}>Aberta por {president ? 'você' : poll.openedByName} às {formatTime(poll.openedAt)}.{president || poll.showPartialResult ? ` ${poll.totalVotes} de ${poll.eligible} votaram.` : ''}</Text>
    {myVoteCard}
    {poll.canVote && <View style={{ marginBottom: 12, marginTop: changing ? 12 : 0 }}>
      <Text style={styles.sectionLabel}>{changing ? 'TROCAR O VOTO' : 'SEU VOTO'}</Text>
      {CHOICES.map(value => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ checked: choice === value, disabled: busy }} disabled={busy}
        style={[styles.option, { borderWidth: 1, borderColor: choice === value ? colors.primary : colors.border }, choice === value && styles.optionActive]}
        onPress={() => pick(value)}>
        <Text style={styles.optionText}>{CHOICE_LABELS[value]}</Text>
        <Ionicons name={choice === value ? 'radio-button-on' : 'radio-button-off'} size={22} color={choice === value ? colors.primary : colors.subtext} />
      </TouchableOpacity>)}
      {explained && <View style={{ marginTop: 8 }}>
        <FormField label="Justificativa (opcional)" placeholder="Ex: Preciso de mais informações antes de decidir." value={justification} maxLength={MAX_JUSTIFICATION} showCount
          multiline editable={!busy} onChangeText={setJustification} style={{ minHeight: 80, textAlignVertical: 'top', paddingTop: 12 }} />
        <Text style={[styles.hint, { marginTop: -6 }]}>Até 280 caracteres. Aparece com o seu nome, junto com o seu voto.</Text>
      </View>}
      <Text style={styles.hint}>Vota quem está na reunião; depois de registrar a saída, não dá mais para votar. {poll.secret
        ? `Seu voto é secreto: ninguém vê em que você votou${president ? '' : ', nem o presidente'}.` : 'Seu voto aparece com o seu nome.'}{poll.allowVoteChange
        ? ' Você pode trocar o voto enquanto a votação estiver aberta.' : ' Depois de confirmado, ele não pode ser trocado.'}</Text>
      {errorLine}
      <FormButton label={changing ? 'Trocar Voto' : 'Confirmar Voto'} icon={changing ? 'swap-horizontal-outline' : 'checkmark-outline'} loading={busy}
        disabled={!choice || unchanged} onPress={vote} />
    </View>}
    {!poll.canVote && !poll.myVote && <Text style={[styles.hint, { marginBottom: 10 }]}>{leftMeeting
      ? 'Você registrou saída da reunião e não pode mais votar.' : 'Só quem registrou entrada na reunião vota.'}</Text>}
    {poll.yes !== null && bars(president ? 'CONTAGEM AO VIVO' : 'RESULTADO PARCIAL')}
    {president && poll.secret && <Text style={styles.hint}>Votação secreta: a contagem só aparece no encerramento, e ninguém vê quem votou em quê.</Text>}
    {voteRows('QUEM VOTOU')}
    {missing('FALTAM VOTAR', 'Aguardando')}
    <Text style={[styles.hint, { marginTop: 12 }]}>{resultHint}</Text>
    {!poll.canVote && errorLine}
    {president && <FormButton label="Encerrar Votação" icon="lock-closed-outline" loading={busy} onPress={closePoll} />}
  </View>;
}
