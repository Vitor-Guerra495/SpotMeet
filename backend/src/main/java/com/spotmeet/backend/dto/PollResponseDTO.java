package com.spotmeet.backend.dto;

import com.spotmeet.backend.model.MeetingParticipant;
import com.spotmeet.backend.model.MeetingPoll;
import com.spotmeet.backend.model.PollVote;
import com.spotmeet.backend.model.PollVote.VoteChoice;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * A vote of the meeting as the app shows it.
 *
 * While it is open, the president sees the live count and who voted; the others see how many can vote, their own vote
 * and, when the president chose the partial result, the count without names. After it closes, the result is shown to everyone.
 * A secret vote never shows who voted what, and shows the count only after it closes, also to the president.
 * Everyone always sees their own vote.
 * Eligible counts each person once: who voted, plus who can vote now (open) or was present at the close (closed).
 */
public class PollResponseDTO {

    public enum PollResult {
        APPROVED,
        REJECTED,
        TIE,
        NO_VOTES
    }

    public record Vote(Long userId, String userName, VoteChoice choice, String justification, LocalDateTime votedAt) {}

    public record Person(Long userId, String userName) {}

    private Long id;
    private String question;
    private String description;
    private String openedByName;
    private LocalDateTime openedAt;
    private boolean closed;
    private LocalDateTime closedAt;
    private String closedByName;
    private boolean closedAutomatically;
    private boolean secret;
    private boolean allowVoteChange;
    private boolean showPartialResult;
    private int eligible;
    private int totalVotes;
    private boolean canVote;
    private Vote myVote;
    private PollResult result;
    private Integer yes;
    private Integer no;
    private Integer abstain;
    private List<Vote> votes;
    private List<Person> notVoted;

    public PollResponseDTO() {}

    /**
     * @param participants invitations of the meeting, ordered by name
     * @param pollVotes    votes of this poll
     */
    public static PollResponseDTO from(MeetingPoll poll, List<MeetingParticipant> participants, List<PollVote> pollVotes,
                                       Long viewerId, boolean president, LocalDateTime now) {
        PollResponseDTO dto = new PollResponseDTO();
        dto.id = poll.getId();
        dto.question = poll.getQuestion();
        dto.description = poll.getDescription();
        dto.openedByName = poll.getOpenedBy().getName();
        dto.openedAt = poll.getOpenedAt();
        dto.closed = poll.isClosedAt(now);
        if (dto.closed) {
            dto.closedAt = poll.closingTime();
            dto.closedByName = poll.getClosedBy() != null ? poll.getClosedBy().getName() : null;
            dto.closedAutomatically = poll.getClosedAt() == null;
        }
        dto.secret = poll.isSecret();
        dto.allowVoteChange = poll.isAllowVoteChange();
        dto.showPartialResult = poll.isShowPartialResult();

        // Open: who entered and has not left. Closed: who was present at the closing time, with both ends
        // inclusive, because ending the meeting records the exits at that same instant.
        List<MeetingParticipant> present = participants.stream()
                .filter(p -> dto.closed ? presentAt(p, dto.closedAt) : inside(p)).toList();
        List<Vote> all = pollVotes.stream()
                .map(v -> new Vote(v.getUser().getId(), v.getUser().getName(), v.getChoice(), v.getJustification(), v.getVotedAt()))
                .toList();
        Set<Long> voters = all.stream().map(Vote::userId).collect(Collectors.toSet());
        Set<Long> counted = new HashSet<>(voters);
        present.forEach(p -> counted.add(p.getUser().getId()));
        dto.eligible = counted.size();
        dto.totalVotes = pollVotes.size();
        dto.myVote = all.stream().filter(v -> v.userId().equals(viewerId)).findFirst().orElse(null);
        boolean viewerPresent = present.stream().anyMatch(p -> p.getUser().getId().equals(viewerId));
        dto.canVote = !dto.closed && viewerPresent && (dto.myVote == null || poll.isAllowVoteChange());

        // In a secret vote even the president gets no count while it is open: a count changing live gives away each new vote.
        if (dto.closed || (!poll.isSecret() && (president || poll.isShowPartialResult()))) {
            dto.yes = (int) all.stream().filter(v -> v.choice() == VoteChoice.YES).count();
            dto.no = (int) all.stream().filter(v -> v.choice() == VoteChoice.NO).count();
            dto.abstain = (int) all.stream().filter(v -> v.choice() == VoteChoice.ABSTAIN).count();
        }
        if (!poll.isSecret() && (dto.closed || president)) dto.votes = all;
        // Who has not voted gives away no choice, so it follows the same rule in a secret vote.
        if (dto.closed || president) {
            dto.notVoted = present.stream().filter(p -> !voters.contains(p.getUser().getId()))
                    .map(p -> new Person(p.getUser().getId(), p.getUser().getName())).toList();
        }
        if (dto.closed) {
            if (all.isEmpty()) dto.result = PollResult.NO_VOTES;
            else if (dto.yes > dto.no) dto.result = PollResult.APPROVED;
            else if (dto.no > dto.yes) dto.result = PollResult.REJECTED;
            else dto.result = PollResult.TIE;
        }
        return dto;
    }

    private static boolean inside(MeetingParticipant p) {
        return p.getEnteredAt() != null && p.getLeftAt() == null;
    }

    private static boolean presentAt(MeetingParticipant p, LocalDateTime time) {
        return p.getEnteredAt() != null && !p.getEnteredAt().isAfter(time)
                && (p.getLeftAt() == null || !p.getLeftAt().isBefore(time));
    }

    public Long getId() { return id; }
    public String getQuestion() { return question; }
    public String getDescription() { return description; }
    public String getOpenedByName() { return openedByName; }
    public LocalDateTime getOpenedAt() { return openedAt; }
    public boolean isClosed() { return closed; }
    public LocalDateTime getClosedAt() { return closedAt; }
    public String getClosedByName() { return closedByName; }
    public boolean isClosedAutomatically() { return closedAutomatically; }
    public boolean isSecret() { return secret; }
    public boolean isAllowVoteChange() { return allowVoteChange; }
    public boolean isShowPartialResult() { return showPartialResult; }
    public int getEligible() { return eligible; }
    public int getTotalVotes() { return totalVotes; }
    public boolean isCanVote() { return canVote; }
    public Vote getMyVote() { return myVote; }
    public PollResult getResult() { return result; }
    public Integer getYes() { return yes; }
    public Integer getNo() { return no; }
    public Integer getAbstain() { return abstain; }
    public List<Vote> getVotes() { return votes; }
    public List<Person> getNotVoted() { return notVoted; }
}
