package com.spotmeet.backend.service;

import com.spotmeet.backend.dto.PollRequestDTO;
import com.spotmeet.backend.dto.PollResponseDTO;
import com.spotmeet.backend.dto.PollVoteDTO;
import com.spotmeet.backend.model.*;
import com.spotmeet.backend.model.Meeting.MeetingStatus;
import com.spotmeet.backend.model.PollVote.VoteChoice;
import com.spotmeet.backend.repository.MeetingParticipantRepository;
import com.spotmeet.backend.repository.MeetingPollRepository;
import com.spotmeet.backend.repository.PollVoteRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * Votes during a meeting: open, vote, close and read the result.
 *
 * Rules:
 *   - Only the president opens a vote, and only while the meeting is in progress.
 *   - People inside the meeting (entry recorded and no exit yet) vote Sim, Não or Abstenção; an abstention can have a
 *     justification of up to 280 characters, except in a secret vote.
 *   - Options chosen when opening: secret vote (nobody sees who voted what, nor the count before the close), vote change
 *     while open (same row, audited without the choice) and partial result (the numbers for everyone while open).
 *     A secret vote has no partial result.
 *   - The vote closes when the president closes it or when the meeting ends; no scheduled task is needed.
 *   - Sim above Não approves, Não above Sim rejects, equal counts are a tie and no vote at all is "Sem votos".
 */
@Service
public class MeetingPollService {

    @Autowired private MeetingPollRepository pollRepo;
    @Autowired private PollVoteRepository voteRepo;
    @Autowired private MeetingParticipantRepository participantRepo;
    @Autowired private MeetingAccess access;

    private List<PollResponseDTO> view(Meeting meeting, User viewer, LocalDateTime now) {
        List<MeetingPoll> polls = pollRepo.findByMeetingIdOrderByOpenedAtAsc(meeting.getId());
        if (polls.isEmpty()) return List.of();
        List<MeetingParticipant> participants = participantRepo.findByMeetingIdOrderByUserNameAsc(meeting.getId());
        Map<Long, List<PollVote>> votes = voteRepo.findByPollIdInOrderByVotedAtAsc(polls.stream().map(MeetingPoll::getId).toList())
                .stream().collect(Collectors.groupingBy(v -> v.getPoll().getId()));
        boolean president = access.isPresident(viewer, meeting.getCommittee());
        return polls.stream()
                .map(p -> PollResponseDTO.from(p, participants, votes.getOrDefault(p.getId(), List.of()), viewer.getId(), president, now))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<PollResponseDTO> list(Long meetingId, String email) {
        Meeting meeting = access.findMeeting(meetingId);
        User user = access.findUser(email);
        access.requireViewer(user, meeting.getCommittee());
        return view(meeting, user, LocalDateTime.now());
    }

    @Transactional
    public List<PollResponseDTO> open(Long meetingId, String email, PollRequestDTO dto) {
        Meeting meeting = access.findMeeting(meetingId);
        User president = access.findUser(email);
        access.requirePresident(president, meeting.getCommittee());
        LocalDateTime now = LocalDateTime.now();
        MeetingStatus status = meeting.statusAt(now);
        if (status != MeetingStatus.IN_PROGRESS) {
            throw new IllegalStateException(status == MeetingStatus.ENDED
                ? "A reunião terminou. Só é possível abrir uma votação com a reunião em andamento."
                : "Só é possível abrir uma votação com a reunião em andamento.");
        }
        String question = access.clean(dto.getQuestion());
        if (question == null) throw new IllegalStateException("Escreva a pergunta da votação.");
        if (dto.isSecret() && dto.isShowPartialResult()) {
            throw new IllegalStateException("A votação secreta não mostra o resultado parcial.");
        }
        MeetingPoll created = new MeetingPoll(meeting, question, access.clean(dto.getDescription()), president, now);
        created.setSecret(dto.isSecret());
        created.setAllowVoteChange(dto.isAllowVoteChange());
        created.setShowPartialResult(dto.isShowPartialResult());
        MeetingPoll poll = pollRepo.save(created);

        access.audit(president, "MEETING_POLL_OPENED", meeting, " | Votação ID: " + poll.getId());
        return view(meeting, president, now);
    }

    @Transactional
    public List<PollResponseDTO> vote(Long meetingId, Long pollId, String email, PollVoteDTO dto) {
        Meeting meeting = access.findMeeting(meetingId);
        User user = access.findUser(email);
        access.requireActiveMember(user, meeting.getCommittee());
        LocalDateTime now = LocalDateTime.now();

        MeetingPoll poll = pollRepo.findForUpdate(meetingId, pollId)
                .orElseThrow(() -> new IllegalArgumentException("Votação não encontrada."));
        if (poll.isClosedAt(now)) {
            throw new IllegalStateException("Esta votação já foi encerrada.");
        }
        if (meeting.statusAt(now) != MeetingStatus.IN_PROGRESS) {
            throw new IllegalStateException("Só é possível votar com a reunião em andamento.");
        }
        MeetingParticipant participant = participantRepo.findByMeetingIdAndUserId(meetingId, user.getId())
                .filter(p -> p.getEnteredAt() != null)
                .orElseThrow(() -> new IllegalStateException("Só quem registrou entrada na reunião pode votar."));
        if (participant.getLeftAt() != null) {
            throw new IllegalStateException("Você registrou saída da reunião e não pode mais votar.");
        }
        String justification = dto.getChoice() == VoteChoice.ABSTAIN && !poll.isSecret() ? access.clean(dto.getJustification()) : null;
        PollVote current = voteRepo.findByPollIdAndUserId(pollId, user.getId()).orElse(null);
        if (current == null) {
            voteRepo.save(new PollVote(poll, user, dto.getChoice(), justification, now));
            access.audit(user, "MEETING_POLL_VOTED", meeting, " | Votação ID: " + pollId);
            return view(meeting, user, now);
        }
        if (!poll.isAllowVoteChange()) {
            throw new IllegalStateException("Você já votou nesta votação. O voto não pode ser trocado.");
        }
        if (current.getChoice() == dto.getChoice() && Objects.equals(current.getJustification(), justification)) {
            throw new IllegalStateException("Esse já é o seu voto.");
        }
        // The same row keeps uq_poll_vote; like the first vote, the audit does not record the choice.
        current.setChoice(dto.getChoice());
        current.setJustification(justification);
        current.setVotedAt(now);
        voteRepo.save(current);
        access.audit(user, "MEETING_POLL_VOTE_CHANGED", meeting, " | Votação ID: " + pollId);
        return view(meeting, user, now);
    }

    @Transactional
    public List<PollResponseDTO> close(Long meetingId, Long pollId, String email) {
        Meeting meeting = access.findMeeting(meetingId);
        User president = access.findUser(email);
        access.requirePresident(president, meeting.getCommittee());
        LocalDateTime now = LocalDateTime.now();

        MeetingPoll poll = pollRepo.findForUpdate(meetingId, pollId)
                .orElseThrow(() -> new IllegalArgumentException("Votação não encontrada."));
        if (poll.isClosedAt(now)) {
            throw new IllegalStateException("Esta votação já foi encerrada.");
        }
        poll.setClosedAt(now);
        poll.setClosedBy(president);
        pollRepo.save(poll);

        access.audit(president, "MEETING_POLL_CLOSED", meeting, " | Votação ID: " + pollId);
        return view(meeting, president, now);
    }
}
