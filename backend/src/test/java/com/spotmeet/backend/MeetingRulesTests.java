package com.spotmeet.backend;

import com.spotmeet.backend.dto.AttendanceListDTO;
import com.spotmeet.backend.dto.MeetingRequestDTO;
import com.spotmeet.backend.dto.MeetingResponseDTO;
import com.spotmeet.backend.dto.*;
import com.spotmeet.backend.dto.PollResponseDTO.PollResult;
import com.spotmeet.backend.model.MeetingMinutes.MinutesStatus;
import com.spotmeet.backend.model.PollVote.VoteChoice;
import com.spotmeet.backend.model.*;
import com.spotmeet.backend.model.CommitteeMember.CommitteeMembershipStatus;
import com.spotmeet.backend.model.CommitteeMember.CommitteeRole;
import com.spotmeet.backend.model.Meeting.MeetingStatus;
import com.spotmeet.backend.model.MeetingParticipant.InvitationResponse;
import com.spotmeet.backend.repository.*;
import com.spotmeet.backend.service.*;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.spotmeet.backend.dto.MeetingRecurrenceDTO;
import org.mockito.ArgumentCaptor;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

// Services are real; repositories are simulated in memory.
class MeetingRulesTests {
    private final Map<Long, Meeting> meetings = new HashMap<>();
    private final List<MeetingParticipant> participants = new ArrayList<>();
    private final Map<Long, CommitteeMember> memberships = new LinkedHashMap<>();
    private final Map<Long, User> users = new HashMap<>();
    private AuditLogRepository audit;
    private Committee committee;
    private MeetingService service;
    private MeetingInvitationService invitation;
    private MeetingAttendanceService attendance;
    private AttendanceListService lists;
    private CommitteeService committeeService;
    private User president, member, outsider, owner;
    private final Map<Long, MeetingSeries> series = new HashMap<>();
    private EmailService mail;
    private final Map<Long, MeetingMinutes> minutesStore = new HashMap<>();
    private final List<MinutesResponse> minutesAnswers = new ArrayList<>();
    private final List<MinutesVersion> minutesVersions = new ArrayList<>();
    private final List<MinutesVersionAnswer> versionAnswers = new ArrayList<>();
    private final List<MeetingPoll> polls = new ArrayList<>();
    private final List<PollVote> votes = new ArrayList<>();
    private MeetingMinutesService minutesService;
    private MeetingPollService pollService;
    private AttendanceReportService reportService;
    private OrganizationRepository orgRepo;
    private OrganizationMemberRepository orgMembers;
    private CommitteeMemberRepository memberRepo;

    private User user(long id, String name) {
        User u = new User(); u.setId(id); u.setName(name); u.setEmail(name.toLowerCase() + "@example.com"); u.setRole("USER");
        users.put(id, u);
        return u;
    }

    private void join(User u, CommitteeRole role) {
        memberships.put(u.getId(), new CommitteeMember(u, committee, CommitteeMembershipStatus.ACTIVE, role, null));
    }

    @BeforeEach
    void setUp() {
        president = user(1, "Ana"); member = user(2, "Bruno"); outsider = user(3, "Caio"); owner = user(4, "Dora");
        Organization org = new Organization(); org.setId(1L); org.setName("Equipe"); org.setOwner(owner); org.setApproved(true);
        committee = new Committee("Eventos", null, org); committee.setId(10L);
        join(president, CommitteeRole.COMMITTEE_ADMIN);
        join(member, CommitteeRole.MEMBER);

        UserRepository userRepo = mock(UserRepository.class);
        when(userRepo.findByEmail(anyString())).thenAnswer(call -> users.values().stream()
            .filter(u -> u.getEmail().equals(call.getArgument(0))).findFirst());

        orgRepo = mock(OrganizationRepository.class);
        when(orgRepo.findById(1L)).thenReturn(Optional.of(org));
        when(orgRepo.findByIdForUpdate(1L)).thenReturn(Optional.of(org));

        CommitteeRepository committeeRepo = mock(CommitteeRepository.class);
        when(committeeRepo.findById(10L)).thenReturn(Optional.of(committee));

        memberRepo = mock(CommitteeMemberRepository.class);
        when(memberRepo.findByUserIdAndCommitteeId(anyLong(), eq(10L)))
            .thenAnswer(call -> Optional.ofNullable(memberships.get(call.<Long>getArgument(0))));
        when(memberRepo.findByCommitteeIdAndStatus(10L, CommitteeMembershipStatus.ACTIVE))
            .thenAnswer(call -> new ArrayList<>(memberships.values()));
        when(memberRepo.existsByUserIdAndCommitteeIdAndStatus(anyLong(), eq(10L), eq(CommitteeMembershipStatus.ACTIVE)))
            .thenAnswer(call -> memberships.containsKey(call.<Long>getArgument(0)));
        when(memberRepo.findByCommitteeIdAndRole(10L, CommitteeRole.COMMITTEE_ADMIN))
            .thenAnswer(call -> memberships.values().stream().filter(m -> m.getRole() == CommitteeRole.COMMITTEE_ADMIN).toList());
        when(memberRepo.save(any())).thenAnswer(call -> call.getArgument(0));
        when(memberRepo.findByUserIdAndStatus(anyLong(), eq(CommitteeMembershipStatus.ACTIVE)))
            .thenAnswer(call -> memberships.values().stream().filter(m -> m.getUser().getId().equals(call.<Long>getArgument(0))).toList());

        audit = mock(AuditLogRepository.class);
        committeeService = new CommitteeService();
        ReflectionTestUtils.setField(committeeService, "committeeRepo", committeeRepo);
        ReflectionTestUtils.setField(committeeService, "committeeMemberRepo", memberRepo);
        ReflectionTestUtils.setField(committeeService, "organizationRepo", orgRepo);
        ReflectionTestUtils.setField(committeeService, "organizationMemberRepo", mock(OrganizationMemberRepository.class));
        ReflectionTestUtils.setField(committeeService, "userRepo", userRepo);
        ReflectionTestUtils.setField(committeeService, "auditLogRepo", audit);

        MeetingRepository meetingRepo = mock(MeetingRepository.class);
        when(meetingRepo.findById(anyLong())).thenAnswer(call -> Optional.ofNullable(meetings.get(call.<Long>getArgument(0))));
        when(meetingRepo.save(any())).thenAnswer(call -> {
            Meeting m = call.getArgument(0);
            if (m.getId() == null) m.setId(100L + meetings.size());
            meetings.put(m.getId(), m);
            return m;
        });
        when(meetingRepo.findByCommitteeIdOrderByStartsAtDesc(10L)).thenAnswer(call -> new ArrayList<>(meetings.values()));
        when(meetingRepo.existsByCommitteeIdAndTitleIgnoreCaseAndStartsAtAndEndsAtAndCanceledAtIsNull(anyLong(), anyString(), any(), any()))
            .thenAnswer(call -> meetings.values().stream().anyMatch(m -> m.getCommittee().getId().equals(call.getArgument(0))
                && m.getTitle().equalsIgnoreCase(call.getArgument(1)) && m.getStartsAt().equals(call.getArgument(2))
                && m.getEndsAt().equals(call.getArgument(3)) && m.getCanceledAt() == null));
        when(meetingRepo.findBySeriesIdOrderByStartsAtAsc(anyLong())).thenAnswer(call -> meetings.values().stream()
            .filter(m -> m.getSeries() != null && m.getSeries().getId().equals(call.<Long>getArgument(0)))
            .sorted(Comparator.comparing(Meeting::getStartsAt)).toList());

        MeetingSeriesRepository seriesRepo = mock(MeetingSeriesRepository.class);
        when(seriesRepo.save(any())).thenAnswer(call -> {
            MeetingSeries row = call.getArgument(0);
            if (row.getId() == null) row.setId(500L + series.size());
            series.put(row.getId(), row);
            return row;
        });
        when(seriesRepo.findByFinishedFalse()).thenAnswer(call -> series.values().stream().filter(row -> !row.isFinished()).toList());

        MeetingParticipantRepository participantRepo = mock(MeetingParticipantRepository.class);
        when(participantRepo.saveAll(any())).thenAnswer(call -> {
            Iterable<MeetingParticipant> list = call.getArgument(0);
            list.forEach(p -> { if (!participants.contains(p)) participants.add(p); });
            return list;
        });
        when(participantRepo.save(any())).thenAnswer(call -> call.getArgument(0));
        doAnswer(call -> { participants.removeAll((Collection<?>) call.getArgument(0)); return null; })
            .when(participantRepo).deleteAll(anyCollection());
        when(participantRepo.findByMeetingIdOrderByUserNameAsc(anyLong())).thenAnswer(call -> participants.stream()
            .filter(p -> p.getMeeting().getId().equals(call.<Long>getArgument(0)))
            .sorted(Comparator.comparing(p -> p.getUser().getName())).toList());
        when(participantRepo.findByMeetingIdIn(any())).thenAnswer(call -> {
            Collection<Long> ids = call.getArgument(0);
            return participants.stream().filter(p -> ids.contains(p.getMeeting().getId())).toList();
        });
        when(participantRepo.findForUpdate(anyLong(), anyLong())).thenAnswer(call -> participants.stream()
            .filter(p -> p.getMeeting().getId().equals(call.<Long>getArgument(0)) && p.getUser().getId().equals(call.<Long>getArgument(1)))
            .findFirst());

        when(participantRepo.findByMeetingIdAndUserId(anyLong(), anyLong())).thenAnswer(call -> participants.stream()
            .filter(p -> p.getMeeting().getId().equals(call.<Long>getArgument(0)) && p.getUser().getId().equals(call.<Long>getArgument(1)))
            .findFirst());
        when(participantRepo.findEnteredByUser(anyLong())).thenAnswer(call -> participants.stream()
            .filter(p -> p.getUser().getId().equals(call.<Long>getArgument(0)) && p.getEnteredAt() != null)
            .sorted(Comparator.comparing((MeetingParticipant p) -> p.getMeeting().getStartsAt()).reversed()).toList());

        MeetingMinutesRepository minutesRepo = mock(MeetingMinutesRepository.class);
        when(minutesRepo.findByMeetingId(anyLong())).thenAnswer(call -> Optional.ofNullable(minutesStore.get(call.<Long>getArgument(0))));
        when(minutesRepo.findForUpdate(anyLong())).thenAnswer(call -> Optional.ofNullable(minutesStore.get(call.<Long>getArgument(0))));
        when(minutesRepo.findByMeetingIdIn(any())).thenAnswer(call -> {
            Collection<Long> ids = call.getArgument(0);
            return minutesStore.values().stream().filter(m -> ids.contains(m.getMeeting().getId())).toList();
        });
        when(minutesRepo.save(any())).thenAnswer(call -> {
            MeetingMinutes m = call.getArgument(0);
            if (m.getId() == null) m.setId(700L + minutesStore.size());
            minutesStore.put(m.getMeeting().getId(), m);
            return m;
        });
        MinutesResponseRepository answerRepo = mock(MinutesResponseRepository.class);
        when(answerRepo.findByMinutesIdOrderByRespondedAtAsc(anyLong())).thenAnswer(call -> minutesAnswers.stream()
            .filter(r -> r.getMinutes().getId().equals(call.<Long>getArgument(0))).toList());
        when(answerRepo.findByMinutesIdInAndUserId(any(), anyLong())).thenAnswer(call -> {
            Collection<Long> ids = call.getArgument(0);
            return minutesAnswers.stream().filter(r -> ids.contains(r.getMinutes().getId()) && r.getUser().getId().equals(call.<Long>getArgument(1))).toList();
        });
        when(answerRepo.existsByMinutesIdAndUserId(anyLong(), anyLong())).thenAnswer(call -> minutesAnswers.stream()
            .anyMatch(r -> r.getMinutes().getId().equals(call.<Long>getArgument(0)) && r.getUser().getId().equals(call.<Long>getArgument(1))));
        when(answerRepo.save(any())).thenAnswer(call -> { minutesAnswers.add(call.getArgument(0)); return call.getArgument(0); });
        doAnswer(call -> { minutesAnswers.removeIf(r -> r.getMinutes().getId().equals(call.<Long>getArgument(0))); return null; })
            .when(answerRepo).deleteByMinutesId(anyLong());

        MeetingPollRepository pollRepo = mock(MeetingPollRepository.class);
        when(pollRepo.findByMeetingIdOrderByOpenedAtAsc(anyLong())).thenAnswer(call -> polls.stream()
            .filter(p -> p.getMeeting().getId().equals(call.<Long>getArgument(0))).toList());
        when(pollRepo.findForUpdate(anyLong(), anyLong())).thenAnswer(call -> polls.stream()
            .filter(p -> p.getMeeting().getId().equals(call.<Long>getArgument(0)) && p.getId().equals(call.<Long>getArgument(1))).findFirst());
        when(pollRepo.save(any())).thenAnswer(call -> {
            MeetingPoll p = call.getArgument(0);
            if (p.getId() == null) { p.setId(900L + polls.size()); polls.add(p); }
            return p;
        });
        PollVoteRepository voteRepo = mock(PollVoteRepository.class);
        when(voteRepo.findByPollIdInOrderByVotedAtAsc(any())).thenAnswer(call -> {
            Collection<Long> ids = call.getArgument(0);
            return votes.stream().filter(v -> ids.contains(v.getPoll().getId())).toList();
        });
        when(voteRepo.findByPollIdAndUserId(anyLong(), anyLong())).thenAnswer(call -> votes.stream()
            .filter(v -> v.getPoll().getId().equals(call.<Long>getArgument(0)) && v.getUser().getId().equals(call.<Long>getArgument(1))).findFirst());
        // A changed vote is saved again as the same object, so it is not added twice.
        when(voteRepo.save(any())).thenAnswer(call -> {
            PollVote v = call.getArgument(0);
            if (votes.stream().noneMatch(saved -> saved == v)) votes.add(v);
            return v;
        });

        MeetingAccess access = new MeetingAccess();
        ReflectionTestUtils.setField(access, "minutesRepo", minutesRepo);
        ReflectionTestUtils.setField(access, "responseRepo", answerRepo);
        ReflectionTestUtils.setField(access, "meetingRepo", meetingRepo);
        ReflectionTestUtils.setField(access, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(access, "committeeRepo", committeeRepo);
        ReflectionTestUtils.setField(access, "committeeMemberRepo", memberRepo);
        ReflectionTestUtils.setField(access, "userRepo", userRepo);
        ReflectionTestUtils.setField(access, "auditLogRepo", audit);
        ReflectionTestUtils.setField(access, "committeeService", committeeService);

        service = new MeetingService();
        ReflectionTestUtils.setField(service, "meetingRepo", meetingRepo);
        ReflectionTestUtils.setField(service, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(service, "committeeMemberRepo", memberRepo);
        ReflectionTestUtils.setField(service, "access", access);
        ReflectionTestUtils.setField(service, "seriesRepo", seriesRepo);
        ReflectionTestUtils.setField(service, "fileService", mock(MeetingFileService.class));
        // Dora owns the organization without taking part in the committee.
        orgMembers = mock(OrganizationMemberRepository.class);
        OrganizationMember ownership = new OrganizationMember();
        ownership.setUser(owner); ownership.setOrganization(org); ownership.setRole(OrganizationMember.OrganizationRole.ORG_OWNER);
        when(orgMembers.findByUserId(owner.getId())).thenReturn(List.of(ownership));
        when(committeeRepo.findByOrganizationId(1L)).thenReturn(List.of(committee));
        ReflectionTestUtils.setField(service, "organizationMemberRepo", orgMembers);
        ReflectionTestUtils.setField(service, "committeeRepo", committeeRepo);
        mail = mock(EmailService.class);
        ReflectionTestUtils.setField(service, "emailService", mail);
        invitation = new MeetingInvitationService();
        ReflectionTestUtils.setField(invitation, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(invitation, "access", access);
        ReflectionTestUtils.setField(invitation, "emailService", mail);
        attendance = new MeetingAttendanceService();
        ReflectionTestUtils.setField(attendance, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(attendance, "access", access);
        ReflectionTestUtils.setField(attendance, "minutesRepo", minutesRepo);
        lists = new AttendanceListService();
        ReflectionTestUtils.setField(lists, "meetingRepo", meetingRepo);
        ReflectionTestUtils.setField(lists, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(lists, "access", access);
        minutesService = new MeetingMinutesService();
        ReflectionTestUtils.setField(minutesService, "minutesRepo", minutesRepo);
        ReflectionTestUtils.setField(minutesService, "responseRepo", answerRepo);
        MinutesVersionRepository versionRepo = mock(MinutesVersionRepository.class);
        when(versionRepo.countByMinutesId(anyLong())).thenAnswer(call -> minutesVersions.stream()
            .filter(v -> v.getMinutes().getId().equals(call.<Long>getArgument(0))).count());
        when(versionRepo.findByMinutesIdOrderByNumberAsc(anyLong())).thenAnswer(call -> minutesVersions.stream()
            .filter(v -> v.getMinutes().getId().equals(call.<Long>getArgument(0))).toList());
        when(versionRepo.save(any())).thenAnswer(call -> {
            MinutesVersion v = call.getArgument(0);
            v.setId(900L + minutesVersions.size());
            minutesVersions.add(v);
            return v;
        });
        MinutesVersionAnswerRepository versionAnswerRepo = mock(MinutesVersionAnswerRepository.class);
        when(versionAnswerRepo.save(any())).thenAnswer(call -> { versionAnswers.add(call.getArgument(0)); return call.getArgument(0); });
        when(versionAnswerRepo.findByVersionIdInOrderByRespondedAtAsc(any())).thenAnswer(call -> {
            Collection<Long> ids = call.getArgument(0);
            return versionAnswers.stream().filter(a -> ids.contains(a.getVersion().getId())).toList();
        });
        ReflectionTestUtils.setField(minutesService, "versionRepo", versionRepo);
        ReflectionTestUtils.setField(minutesService, "versionAnswerRepo", versionAnswerRepo);
        ReflectionTestUtils.setField(minutesService, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(minutesService, "emailService", mail);
        ReflectionTestUtils.setField(minutesService, "access", access);
        pollService = new MeetingPollService();
        ReflectionTestUtils.setField(pollService, "pollRepo", pollRepo);
        ReflectionTestUtils.setField(pollService, "voteRepo", voteRepo);
        ReflectionTestUtils.setField(pollService, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(pollService, "access", access);
        reportService = new AttendanceReportService();
        ReflectionTestUtils.setField(reportService, "participantRepo", participantRepo);
        ReflectionTestUtils.setField(reportService, "organizationMemberRepo", orgMembers);
        ReflectionTestUtils.setField(reportService, "committeeMemberRepo", memberRepo);
        ReflectionTestUtils.setField(reportService, "access", access);
    }

    private MeetingResponseDTO answer(Long meetingId, String email, boolean accept) {
        return invitation.respond(meetingId, email, accept, null);
    }

    private MeetingRequestDTO request(LocalDateTime start, LocalDateTime end) {
        MeetingRequestDTO dto = new MeetingRequestDTO();
        dto.setTitle("Planejamento   semanal"); dto.setAgenda("  Pauta 1  "); dto.setLocation("");
        dto.setStartsAt(start); dto.setEndsAt(end);
        return dto;
    }

    private int scheduled;

    // Each call is another meeting: the same title and time would be refused as a repetition.
    private MeetingResponseDTO schedule() {
        LocalDateTime start = LocalDateTime.now().plusDays(1).plusMinutes(scheduled++);
        return service.createMeeting(10L, president.getEmail(), request(start, start.plusHours(2)));
    }

    // Moves the meeting to the clock window so the in-progress rules can be tested.
    private Meeting startNow(MeetingResponseDTO created) {
        Meeting meeting = meetings.get(created.getId());
        meeting.setStartsAt(LocalDateTime.now().minusMinutes(30));
        meeting.setEndsAt(LocalDateTime.now().plusHours(1));
        return meeting;
    }

    @Test
    void theSameMeetingIsNotScheduledTwice() {
        LocalDateTime start = LocalDateTime.now().plusDays(1).withNano(0);
        service.createMeeting(10L, president.getEmail(), request(start, start.plusHours(2)));
        MeetingRequestDTO again = request(start, start.plusHours(2));
        again.setTitle("  planejamento   SEMANAL ");
        IllegalStateException duplicate = assertThrows(IllegalStateException.class,
            () -> service.createMeeting(10L, president.getEmail(), again));
        assertEquals("Já existe uma reunião desta comissão com o mesmo título e horário. Confira a lista de reuniões.", duplicate.getMessage());
        assertEquals(1, meetings.size());
        service.createMeeting(10L, president.getEmail(), request(start.plusHours(3), start.plusHours(5)));
        meetings.values().stream().filter(m -> m.getStartsAt().equals(start)).findFirst().orElseThrow().setCanceledAt(LocalDateTime.now());
        service.createMeeting(10L, president.getEmail(), request(start, start.plusHours(2)));
        assertEquals(3, meetings.size());
    }

    @Test
    void aDeletedAccountStaysInTheCommitteeButIsNotInvited() {
        User gone = user(5, "Usuário excluído");
        gone.setDeletedAt(LocalDateTime.now());
        join(gone, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        assertEquals(2, created.getTotalInvited(), "only the president and Bruno are invited");
        LocalDateTime start = LocalDateTime.now().plusDays(3);
        MeetingRequestDTO chosen = request(start, start.plusHours(1));
        chosen.setInvitedUserIds(List.of(gone.getId()));
        IllegalStateException error = assertThrows(IllegalStateException.class,
            () -> service.createMeeting(10L, president.getEmail(), chosen));
        assertEquals("Só integrantes ativos da comissão podem ser convidados.", error.getMessage());
    }

    @Test
    void presidentSchedulesAndInvitesAllActiveMembers() {
        MeetingResponseDTO created = schedule();
        assertEquals("Planejamento semanal", created.getTitle());
        assertEquals("Pauta 1", created.getAgenda());
        assertNull(created.getLocation());
        assertEquals(MeetingStatus.SCHEDULED, created.getStatus());
        assertEquals(2, created.getTotalInvited());
        assertEquals(1, created.getTotalAccepted());
        assertEquals(1, created.getTotalPending());
        assertEquals(InvitationResponse.ACCEPTED, created.getMyResponse());
        verify(audit).save(argThat(log -> "MEETING_CREATED".equals(log.getAction())));
    }

    @Test
    void onlyThePresidentSchedules() {
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        assertThrows(SecurityException.class, () -> service.createMeeting(10L, member.getEmail(), request(start, start.plusHours(1))));
        assertThrows(SecurityException.class, () -> service.createMeeting(10L, owner.getEmail(), request(start, start.plusHours(1))));
        assertThrows(SecurityException.class, () -> service.createMeeting(10L, outsider.getEmail(), request(start, start.plusHours(1))));
    }

    @Test
    void startMustBeInTheFuture() {
        LocalDateTime past = LocalDateTime.now().minusMinutes(1);
        assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), request(past, past.plusHours(1))));
    }

    @Test
    void requestValidationRejectsBadTimes() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        assertTrue(validator.validate(request(start, start.plusHours(2))).isEmpty());
        assertFalse(validator.validate(request(start, start)).isEmpty());
        assertFalse(validator.validate(request(start, start.minusHours(1))).isEmpty());
        assertTrue(validator.validate(request(start, start.plusHours(24))).isEmpty());
        assertTrue(validator.validate(request(start, start.plusDays(3))).isEmpty());
        MeetingRequestDTO noTitle = request(start, start.plusHours(1)); noTitle.setTitle("  ");
        assertFalse(validator.validate(noTitle).isEmpty());
        MeetingRequestDTO longAgenda = request(start, start.plusHours(1)); longAgenda.setAgenda("a".repeat(2001));
        assertFalse(validator.validate(longAgenda).isEmpty());
        MeetingRequestDTO noDates = request(null, null);
        assertEquals(2, validator.validate(noDates).size());
    }

    @Test
    void visibilityIsLimitedToMembersAndOrganizationLeaders() {
        MeetingResponseDTO created = schedule();
        assertEquals(created.getId(), service.getMeeting(created.getId(), member.getEmail()).getId());
        assertEquals(created.getId(), service.getMeeting(created.getId(), owner.getEmail()).getId());
        assertThrows(SecurityException.class, () -> service.getMeeting(created.getId(), outsider.getEmail()));
        assertThrows(SecurityException.class, () -> service.listCommitteeMeetings(10L, outsider.getEmail()));
        assertEquals(1, service.listCommitteeMeetings(10L, member.getEmail()).size());
        assertNull(service.listCommitteeMeetings(10L, member.getEmail()).get(0).getParticipants());
    }

    @Test
    void aNewPresidentSeesTheMeetingsScheduledBeforeTheDesignation() {
        MeetingResponseDTO created = schedule();
        join(outsider, CommitteeRole.MEMBER);
        assertTrue(service.listMyMeetings(outsider.getEmail()).isEmpty());

        memberships.get(president.getId()).setRole(CommitteeRole.MEMBER);
        memberships.get(outsider.getId()).setRole(CommitteeRole.COMMITTEE_ADMIN);
        List<MeetingResponseDTO> mine = service.listMyMeetings(outsider.getEmail());
        assertEquals(1, mine.size());
        assertEquals(created.getId(), mine.get(0).getId());
        assertNull(mine.get(0).getMyResponse());
        assertTrue(service.listMyMeetings(member.getEmail()).isEmpty());
    }

    @Test
    void memberAnswersAndChangesTheAnswerUntilTheEnd() {
        MeetingResponseDTO created = schedule();
        assertEquals(InvitationResponse.DECLINED, answer(created.getId(), member.getEmail(), false).getMyResponse());
        MeetingResponseDTO accepted = answer(created.getId(), member.getEmail(), true);
        assertEquals(InvitationResponse.ACCEPTED, accepted.getMyResponse());
        assertEquals(2, accepted.getTotalAccepted());
        assertThrows(SecurityException.class, () -> answer(created.getId(), outsider.getEmail(), true));
    }

    @Test
    void invitedOnlyAtCreation() {
        MeetingResponseDTO created = schedule();
        User late = user(5, "Eva");
        join(late, CommitteeRole.MEMBER);
        assertThrows(IllegalStateException.class, () -> answer(created.getId(), late.getEmail(), true));
    }

    @Test
    void canceledOrEndedMeetingRefusesAnswers() {
        MeetingResponseDTO created = schedule();
        service.cancelMeeting(created.getId(), president.getEmail());
        assertThrows(IllegalStateException.class, () -> answer(created.getId(), member.getEmail(), true));
        assertThrows(IllegalStateException.class, () -> service.cancelMeeting(created.getId(), president.getEmail()));
        assertThrows(IllegalStateException.class, () -> service.updateMeeting(created.getId(), president.getEmail(),
            request(LocalDateTime.now().plusDays(2), LocalDateTime.now().plusDays(2).plusHours(1))));
    }

    @Test
    void thePresidentEditsScheduledAndInProgressMeetingsButNotEndedOnes() {
        MeetingResponseDTO created = schedule();
        LocalDateTime newStart = LocalDateTime.now().plusDays(3);
        MeetingRequestDTO edit = request(newStart, newStart.plusHours(1));
        assertThrows(SecurityException.class, () -> service.updateMeeting(created.getId(), member.getEmail(), edit));
        assertEquals(newStart, service.updateMeeting(created.getId(), president.getEmail(), edit).getStartsAt());

        // In progress: the start stays in the past and only the end moves.
        Meeting meeting = startNow(created);
        LocalDateTime start = meeting.getStartsAt();
        MeetingRequestDTO longer = request(start, LocalDateTime.now().plusHours(3));
        longer.setTitle("Planejamento estendido");
        MeetingResponseDTO extended = service.updateMeeting(created.getId(), president.getEmail(), longer);
        assertEquals(MeetingStatus.IN_PROGRESS, extended.getStatus());
        assertEquals("Planejamento estendido", extended.getTitle());
        MeetingRequestDTO earlier = request(start.minusHours(1), LocalDateTime.now().plusHours(3));
        assertThrows(IllegalStateException.class, () -> service.updateMeeting(created.getId(), president.getEmail(), earlier));
        MeetingRequestDTO finished = request(start, LocalDateTime.now().minusMinutes(1));
        assertThrows(IllegalStateException.class, () -> service.updateMeeting(created.getId(), president.getEmail(), finished));

        meeting.setStartsAt(LocalDateTime.now().minusHours(3));
        meeting.setEndsAt(LocalDateTime.now().minusHours(1));
        assertThrows(IllegalStateException.class, () -> service.updateMeeting(created.getId(), president.getEmail(), edit));
        assertThrows(SecurityException.class, () -> service.cancelMeeting(created.getId(), member.getEmail()));
    }

    @Test
    void entryAndExitFollowTheMeetingWindow() {
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        assertThrows(IllegalStateException.class, () -> attendance.registerEntry(id, member.getId(), member.getEmail()));
        Meeting meeting = startNow(created);

        assertThrows(IllegalStateException.class, () -> attendance.registerExit(id, member.getId(), member.getEmail()));
        attendance.registerEntry(id, member.getId(), member.getEmail());
        assertThrows(IllegalStateException.class, () -> attendance.registerEntry(id, member.getId(), member.getEmail()));
        attendance.registerExit(id, member.getId(), member.getEmail());
        assertThrows(IllegalStateException.class, () -> attendance.registerExit(id, member.getId(), member.getEmail()));

        meeting.setStartsAt(LocalDateTime.now().minusHours(3));
        meeting.setEndsAt(LocalDateTime.now().minusHours(1));
        assertThrows(IllegalStateException.class, () -> attendance.registerEntry(id, president.getId(), president.getEmail()));
    }

    @Test
    void onlyThePresidentRegistersForSomeoneElse() {
        MeetingResponseDTO created = schedule();
        startNow(created);
        Long id = created.getId();
        assertThrows(SecurityException.class, () -> attendance.registerEntry(id, president.getId(), member.getEmail()));
        assertThrows(SecurityException.class, () -> attendance.registerEntry(id, member.getId(), outsider.getEmail()));
        assertThrows(SecurityException.class, () -> attendance.registerEntry(id, member.getId(), owner.getEmail()));
        attendance.registerEntry(id, member.getId(), president.getEmail());
        assertThrows(IllegalStateException.class, () -> attendance.registerEntry(id, outsider.getId(), president.getEmail()));
    }

    @Test
    void presidentCorrectsAttendance() {
        MeetingResponseDTO created = schedule();
        startNow(created);
        Long id = created.getId();
        attendance.registerEntry(id, member.getId(), member.getEmail());
        assertThrows(SecurityException.class, () -> attendance.resetAttendance(id, member.getId(), member.getEmail()));
        attendance.resetAttendance(id, member.getId(), president.getEmail());
        attendance.registerEntry(id, member.getId(), member.getEmail());
    }

    @Test
    void attendanceListIsGeneratedByThePresidentAndReadByViewers() {
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        assertThrows(IllegalStateException.class, () -> lists.generate(id, president.getEmail()));
        Meeting meeting = startNow(created);
        attendance.registerEntry(id, president.getId(), president.getEmail());
        attendance.registerEntry(id, member.getId(), member.getEmail());
        attendance.registerExit(id, member.getId(), member.getEmail());

        assertThrows(IllegalStateException.class, () -> lists.get(id, member.getEmail()));
        assertThrows(SecurityException.class, () -> lists.generate(id, member.getEmail()));
        AttendanceListDTO list = lists.generate(id, president.getEmail());
        assertEquals(2, list.getTotalInvited());
        assertEquals(2, list.getTotalPresent());
        assertEquals(0, list.getTotalAbsent());
        assertEquals("Ana", list.getRows().get(0).getUserName());
        assertEquals(AttendanceListDTO.Situation.PRESENT, list.getRows().get(0).getSituation());
        assertNotNull(list.getRows().get(1).getDurationMinutes());
        assertEquals(2, lists.get(id, member.getEmail()).getRows().size());
        assertEquals(2, lists.get(id, owner.getEmail()).getRows().size());
        assertThrows(SecurityException.class, () -> lists.get(id, outsider.getEmail()));

        attendance.resetAttendance(id, member.getId(), president.getEmail());
        assertThrows(IllegalStateException.class, () -> lists.get(id, member.getEmail()));
        AttendanceListDTO regenerated = lists.generate(id, president.getEmail());
        assertEquals(1, regenerated.getTotalPresent());
        assertEquals(1, regenerated.getTotalAbsent());
        assertEquals(AttendanceListDTO.Situation.ABSENT, regenerated.getRows().get(1).getSituation());

        meeting.setStartsAt(LocalDateTime.now().minusHours(3));
        meeting.setEndsAt(LocalDateTime.now().minusHours(1));
        AttendanceListDTO ended = lists.generate(id, president.getEmail());
        assertEquals(AttendanceListDTO.Situation.EXIT_NOT_RECORDED, ended.getRows().get(0).getSituation());
        assertEquals(1, ended.getTotalPresent());
    }

    @Test
    void canceledMeetingHasNoAttendanceList() {
        MeetingResponseDTO created = schedule();
        startNow(created);
        service.cancelMeeting(created.getId(), president.getEmail());
        assertThrows(IllegalStateException.class, () -> lists.generate(created.getId(), president.getEmail()));
    }

    @Test
    void ownerDesignatesAndReplacesThePresident() {
        assertThrows(SecurityException.class, () -> committeeService.assignPresident(10L, member.getId(), member.getEmail()));
        assertThrows(SecurityException.class, () -> committeeService.assignPresident(10L, member.getId(), president.getEmail()));
        assertThrows(IllegalStateException.class, () -> committeeService.assignPresident(10L, outsider.getId(), owner.getEmail()));

        committeeService.assignPresident(10L, member.getId(), owner.getEmail());
        assertEquals(CommitteeRole.COMMITTEE_ADMIN, memberships.get(member.getId()).getRole());
        assertEquals(CommitteeRole.MEMBER, memberships.get(president.getId()).getRole());
        verify(audit).save(argThat(log -> "COMMITTEE_PRESIDENT_ASSIGNED".equals(log.getAction())));

        LocalDateTime start = LocalDateTime.now().plusDays(1);
        assertThrows(SecurityException.class, () -> service.createMeeting(10L, president.getEmail(), request(start, start.plusHours(1))));
        assertNotNull(service.createMeeting(10L, member.getEmail(), request(start, start.plusHours(1))).getId());
    }

    @Test
    void activeMembersListIsRestrictedToMembersAndLeaders() {
        assertEquals(2, committeeService.listActiveMembers(10L, member.getEmail()).size());
        assertEquals(2, committeeService.listActiveMembers(10L, owner.getEmail()).size());
        assertThrows(SecurityException.class, () -> committeeService.listActiveMembers(10L, outsider.getEmail()));
    }

    @Test
    void presidedCommitteesListsOnlyTheCommitteesOfThePresident() {
        assertEquals(1, committeeService.listPresidedCommittees(president.getEmail()).size());
        assertEquals(0, committeeService.listPresidedCommittees(member.getEmail()).size());
        assertEquals(0, committeeService.listPresidedCommittees(outsider.getEmail()).size());
    }

    @Test
    void presidentChoosesWhoIsInvitedAndCanChangeItBeforeTheStart() {
        User late = user(5, "Eva");
        join(late, CommitteeRole.MEMBER);
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        MeetingRequestDTO dto = request(start, start.plusHours(1));
        dto.setInvitedUserIds(List.of(member.getId()));
        MeetingResponseDTO created = service.createMeeting(10L, president.getEmail(), dto);
        assertEquals(2, created.getTotalInvited());

        MeetingRequestDTO outsiderDto = request(start, start.plusHours(1));
        outsiderDto.setInvitedUserIds(List.of(outsider.getId()));
        assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), outsiderDto));

        MeetingRequestDTO edit = request(start, start.plusHours(1));
        edit.setInvitedUserIds(List.of(late.getId()));
        MeetingResponseDTO edited = service.updateMeeting(created.getId(), president.getEmail(), edit);
        assertEquals(List.of("Ana", "Eva"), edited.getParticipants().stream().map(MeetingResponseDTO.ParticipantDTO::getUserName).toList());

        MeetingRequestDTO keep = request(start, start.plusHours(1));
        assertEquals(2, service.updateMeeting(created.getId(), president.getEmail(), keep).getTotalInvited());
    }

    @Test
    void priorityDefaultsToMediumAndLinkAcceptsWebAddressesWithoutTheScheme() {
        MeetingResponseDTO created = schedule();
        assertEquals(Meeting.MeetingPriority.MEDIUM, created.getPriority());
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        MeetingRequestDTO high = request(start, start.plusHours(1));
        high.setPriority(Meeting.MeetingPriority.HIGH);
        high.setLink("  https://meet.example.com/sala  ");
        MeetingResponseDTO saved = service.createMeeting(10L, president.getEmail(), high);
        assertEquals(Meeting.MeetingPriority.HIGH, saved.getPriority());

        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();
        for (String valid : new String[] {"https://meet.example.com/x?a=1", "http://exemplo.com", "", "youtube.com", "www.meet.example.com/sala"}) {
            MeetingRequestDTO ok = request(start, start.plusHours(1)); ok.setLink(valid);
            assertTrue(validator.validate(ok).isEmpty(), valid);
        }
        MeetingRequestDTO bare = request(start, start.plusHours(1)); bare.setLink("  youtube.com/live  ");
        assertEquals("https://youtube.com/live", bare.getLink());
        for (String invalid : new String[] {"javascript:alert(1)", "ftp://exemplo.com", "localhost", "https://a b", "a".repeat(300) + ".com"}) {
            MeetingRequestDTO bad = request(start, start.plusHours(1)); bad.setLink(invalid);
            assertFalse(validator.validate(bad).isEmpty(), invalid);
        }
    }

    @Test
    void declineKeepsTheCommentAndAcceptClearsIt() {
        MeetingResponseDTO created = schedule();
        MeetingResponseDTO declined = invitation.respond(created.getId(), member.getEmail(), false, "  Não é da minha área  ");
        assertEquals("Não é da minha área", declined.getParticipants().get(1).getResponseComment());
        MeetingResponseDTO accepted = invitation.respond(created.getId(), member.getEmail(), true, "ignorado");
        assertNull(accepted.getParticipants().get(1).getResponseComment());
        MeetingResponseDTO blank = invitation.respond(created.getId(), member.getEmail(), false, "   ");
        assertNull(blank.getParticipants().get(1).getResponseComment());
    }

    @Test
    void eachNewRefusalEmailsThePresidentOnce() {
        MeetingResponseDTO created = schedule();
        invitation.respond(created.getId(), member.getEmail(), false, "Viagem marcada");
        verify(mail, times(1)).sendInvitationDeclinedEmail(eq(president.getEmail()), eq("Ana"), any(), eq("Bruno"), eq("Viagem marcada"));
        invitation.respond(created.getId(), member.getEmail(), false, "Viagem marcada");
        verify(mail, times(1)).sendInvitationDeclinedEmail(any(), any(), any(), eq("Bruno"), any());
        answer(created.getId(), member.getEmail(), true);
        answer(created.getId(), member.getEmail(), false);
        verify(mail, times(2)).sendInvitationDeclinedEmail(any(), any(), any(), eq("Bruno"), any());
        answer(created.getId(), president.getEmail(), false);
        verify(mail, never()).sendInvitationDeclinedEmail(any(), any(), any(), eq("Ana"), any());
    }

    @Test
    void onlyThePresidentReceivesTheRefusalsInTheList() {
        MeetingResponseDTO created = schedule();
        invitation.respond(created.getId(), member.getEmail(), false, "Viagem marcada");
        MeetingResponseDTO forPresident = service.listMyMeetings(president.getEmail()).get(0);
        assertEquals(1, forPresident.getDeclines().size());
        assertEquals("Bruno", forPresident.getDeclines().get(0).getUserName());
        assertEquals("Viagem marcada", forPresident.getDeclines().get(0).getResponseComment());
        assertNull(service.getMeeting(created.getId(), member.getEmail()).getDeclines());
        answer(created.getId(), member.getEmail(), true);
        assertTrue(service.listMyMeetings(president.getEmail()).get(0).getDeclines().isEmpty());
    }

    @Test
    void organizationLeadersFollowTheMeetingsWithoutAnInvitation() {
        MeetingResponseDTO created = schedule();
        List<MeetingResponseDTO> forOwner = service.listMyMeetings(owner.getEmail());
        assertEquals(1, forOwner.size());
        assertEquals(created.getId(), forOwner.get(0).getId());
        assertNull(forOwner.get(0).getMyResponse());
        assertNull(forOwner.get(0).getDeclines());
        assertTrue(service.listMyMeetings(outsider.getEmail()).isEmpty());
        assertThrows(SecurityException.class, () -> answer(created.getId(), owner.getEmail(), true));
    }

    @Test
    void recordsKeepWhoMadeThemAndTheBulkActionsSkipTheRightPeople() {
        User late = user(5, "Eva");
        join(late, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        answer(id, member.getEmail(), true);
        answer(id, late.getEmail(), false);

        assertThrows(SecurityException.class, () -> attendance.registerAllEntries(id, member.getEmail()));
        attendance.registerEntry(id, member.getId(), member.getEmail());
        MeetingResponseDTO afterEntries = attendance.registerAllEntries(id, president.getEmail());
        MeetingResponseDTO.ParticipantDTO ana = afterEntries.getParticipants().get(0);
        MeetingResponseDTO.ParticipantDTO bruno = afterEntries.getParticipants().get(1);
        MeetingResponseDTO.ParticipantDTO eva = afterEntries.getParticipants().get(2);
        assertEquals("Ana", ana.getEnteredByName());
        assertEquals("Bruno", bruno.getEnteredByName());
        assertNull(eva.getEnteredAt());

        attendance.registerExit(id, member.getId(), member.getEmail());
        MeetingResponseDTO afterExits = attendance.registerAllExits(id, president.getEmail());
        assertEquals("Bruno", afterExits.getParticipants().get(1).getLeftByName());
        assertEquals("Ana", afterExits.getParticipants().get(0).getLeftByName());
        assertNull(afterExits.getParticipants().get(2).getLeftAt());
        assertThrows(SecurityException.class, () -> attendance.registerAllExits(id, member.getEmail()));

        attendance.resetAttendance(id, member.getId(), president.getEmail());
        MeetingResponseDTO cleared = service.getMeeting(id, president.getEmail());
        assertNull(cleared.getParticipants().get(1).getEnteredByName());
        assertNull(cleared.getParticipants().get(1).getLeftByName());
    }

    @Test
    void bulkActionsNeedAMeetingInProgress() {
        MeetingResponseDTO created = schedule();
        assertThrows(IllegalStateException.class, () -> attendance.registerAllEntries(created.getId(), president.getEmail()));
        assertThrows(IllegalStateException.class, () -> attendance.registerAllExits(created.getId(), president.getEmail()));
    }

    @Test
    void thePresidentEndsAMeetingInProgressAndTheExitsShareTheEndInstant() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        IllegalStateException early = assertThrows(IllegalStateException.class, () -> service.endMeeting(id, president.getEmail()));
        assertEquals("Só é possível encerrar uma reunião em andamento.", early.getMessage());

        Meeting meeting = startNow(created);
        meeting.setAllDay(true);
        LocalDateTime planned = meeting.getEndsAt();
        assertEquals(MeetingStatus.IN_PROGRESS, meeting.statusAt(planned.minusNanos(1)));
        assertEquals(MeetingStatus.ENDED, meeting.statusAt(planned));
        assertThrows(SecurityException.class, () -> service.endMeeting(id, member.getEmail()));

        attendance.registerEntry(id, president.getId(), president.getEmail());
        attendance.registerEntry(id, member.getId(), member.getEmail());
        attendance.registerEntry(id, outsider.getId(), outsider.getEmail());
        attendance.registerExit(id, outsider.getId(), outsider.getEmail());
        pollService.open(id, president.getEmail(), question("Aprovar?"));
        lists.generate(id, president.getEmail());
        assertThrows(IllegalStateException.class, () -> minutesService.saveDraft(id, president.getEmail(), text("Contas", null)));

        MeetingResponseDTO ended = service.endMeeting(id, president.getEmail());
        LocalDateTime end = meeting.getEndsAt();
        assertEquals(MeetingStatus.ENDED, ended.getStatus());
        assertTrue(end.isBefore(planned));
        assertFalse(meeting.isAllDay());

        // Who was still inside leaves at the end instant, in the president's name; an earlier exit is kept.
        MeetingResponseDTO.ParticipantDTO ana = ended.getParticipants().get(0);
        MeetingResponseDTO.ParticipantDTO bruno = ended.getParticipants().get(1);
        MeetingResponseDTO.ParticipantDTO caio = ended.getParticipants().get(2);
        assertEquals(end, ana.getLeftAt());
        assertEquals(end, bruno.getLeftAt());
        assertEquals("Ana", bruno.getLeftByName());
        assertEquals("Caio", caio.getLeftByName());
        assertFalse(caio.getLeftAt().isAfter(end));

        // The list generated before is no longer valid, the open vote closed and the minutes are released.
        assertNull(meeting.getAttendanceListGeneratedAt());
        assertTrue(pollService.list(id, member.getEmail()).get(0).isClosedAutomatically());
        assertEquals(MinutesStatus.DRAFT, minutesService.saveDraft(id, president.getEmail(), text("Contas", null)).getStatus());
        verify(audit).save(argThat(log -> "MEETING_ENDED".equals(log.getAction())
            && log.getDetails().contains("| Término previsto: ") && log.getDetails().endsWith("| Saídas: 2")));
        verify(audit, never()).save(argThat(log -> "MEETING_EXITS_REGISTERED_BULK".equals(log.getAction())));

        assertThrows(IllegalStateException.class, () -> service.endMeeting(id, president.getEmail()));
        assertThrows(IllegalStateException.class, () -> attendance.registerEntry(id, member.getId(), member.getEmail()));
        assertThrows(IllegalStateException.class, () -> service.cancelMeeting(id, president.getEmail()));
    }

    private MeetingRecurrenceDTO rule(MeetingSeries.Frequency frequency) {
        MeetingRecurrenceDTO rule = new MeetingRecurrenceDTO();
        rule.setFrequency(frequency);
        return rule;
    }

    @Test
    void allDayMeetingCoversWholeDaysAndCanStartToday() {
        LocalDateTime today = LocalDateTime.now().withHour(9);
        MeetingRequestDTO dto = request(today, today.plusDays(2).withHour(8));
        dto.setAllDay(true);
        MeetingResponseDTO created = service.createMeeting(10L, president.getEmail(), dto);
        assertTrue(created.isAllDay());
        assertEquals(today.toLocalDate().atStartOfDay(), created.getStartsAt());
        assertEquals(today.toLocalDate().plusDays(2).atTime(23, 59, 59), created.getEndsAt());
        assertEquals(MeetingStatus.IN_PROGRESS, created.getStatus());

        MeetingRequestDTO yesterday = request(today.minusDays(1), today.minusDays(1));
        yesterday.setAllDay(true);
        assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), yesterday));
    }

    @Test
    void modalityKeepsOnlyThePlaceOrTheLinkItUses() {
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        MeetingRequestDTO online = request(start, start.plusHours(1));
        online.setLocation("Sala 3"); online.setLink("meet.example.com/x"); online.setModality(Meeting.MeetingModality.ONLINE);
        MeetingResponseDTO saved = service.createMeeting(10L, president.getEmail(), online);
        assertNull(saved.getLocation());
        assertEquals("https://meet.example.com/x", saved.getLink());

        MeetingRequestDTO both = request(start.plusHours(2), start.plusHours(3));
        both.setLocation("Sala 3"); both.setLink("meet.example.com/x");
        assertEquals(Meeting.MeetingModality.HYBRID, service.createMeeting(10L, president.getEmail(), both).getModality());
    }

    @Test
    void allDaySeriesDatesEndAtTheLastSecondOfTheDay() {
        LocalDateTime start = LocalDateTime.now().plusDays(1);
        MeetingRequestDTO dto = request(start, start.plusHours(1));
        dto.setAllDay(true);
        dto.setRecurrence(rule(MeetingSeries.Frequency.WEEKLY));
        service.createMeeting(10L, president.getEmail(), dto);
        assertFalse(meetings.isEmpty());
        for (Meeting date : meetings.values()) {
            assertEquals(date.getStartsAt().toLocalDate().atTime(23, 59, 59), date.getEndsAt());
        }
    }

    @Test
    void weeklySeriesCreatesTheNextThreeMonthsAndSendsOneInvitation() {
        LocalDateTime start = LocalDateTime.now().plusDays(1).withHour(16).withMinute(0).withSecond(0).withNano(0);
        MeetingRequestDTO dto = request(start, start.plusHours(1));
        dto.setRecurrence(rule(MeetingSeries.Frequency.WEEKLY));
        MeetingResponseDTO first = service.createMeeting(10L, president.getEmail(), dto);

        assertNotNull(first.getSeriesId());
        assertEquals(start, first.getStartsAt());
        List<Meeting> dates = meetings.values().stream().sorted(Comparator.comparing(Meeting::getStartsAt)).toList();
        assertTrue(dates.size() >= 12 && dates.size() <= 15, "datas: " + dates.size());
        for (int i = 1; i < dates.size(); i++) {
            assertEquals(dates.get(i - 1).getStartsAt().plusWeeks(1), dates.get(i).getStartsAt());
            assertEquals(Duration.ofHours(1), Duration.between(dates.get(i).getStartsAt(), dates.get(i).getEndsAt()));
        }
        assertTrue(dates.get(dates.size() - 1).getStartsAt().toLocalDate().isBefore(LocalDate.now().plusMonths(3).plusDays(1)));
        assertEquals(dates.size() * 2L, participants.size());
        verify(mail, times(1)).sendMeetingInvitationEmail(eq(member.getEmail()), eq("Bruno"), any(), eq("Ana"));
        verify(mail, never()).sendMeetingInvitationEmail(eq(president.getEmail()), any(), any(), any());

        // Later runs add only the dates that entered the window.
        int before = meetings.size();
        service.extendSeries();
        assertEquals(before, meetings.size());
    }

    @Test
    void seriesEndsAfterTheChosenNumberOfTimesAndRejectsOverlaps() {
        LocalDateTime start = LocalDateTime.now().plusDays(1).withHour(10).withMinute(0).withSecond(0).withNano(0);
        MeetingRequestDTO dto = request(start, start.plusHours(1));
        MeetingRecurrenceDTO daily = rule(MeetingSeries.Frequency.DAILY);
        daily.setOccurrences(4);
        dto.setRecurrence(daily);
        service.createMeeting(10L, president.getEmail(), dto);
        assertEquals(4, meetings.size());
        assertTrue(series.values().iterator().next().isFinished());

        MeetingRequestDTO long3Days = request(start, start.plusDays(3));
        long3Days.setRecurrence(rule(MeetingSeries.Frequency.DAILY));
        assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), long3Days));

        MeetingRequestDTO again = request(start, start.plusHours(1));
        again.setRecurrence(rule(MeetingSeries.Frequency.DAILY));
        assertEquals("Já existe uma reunião desta comissão com o mesmo título e horário. Confira a lista de reuniões.",
            assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), again)).getMessage());

        MeetingRequestDTO both = request(start.plusHours(2), start.plusHours(3));
        MeetingRecurrenceDTO twoEnds = rule(MeetingSeries.Frequency.DAILY);
        twoEnds.setOccurrences(2); twoEnds.setEndDate(start.toLocalDate().plusDays(5));
        both.setRecurrence(twoEnds);
        assertEquals("Escolha só uma forma de terminar a repetição: em uma data ou após um número de vezes.",
            assertThrows(IllegalStateException.class, () -> service.createMeeting(10L, president.getEmail(), both)).getMessage());
    }

    @Test
    void cancelKeepsTheReasonAndEmailsTheGuests() {
        MeetingResponseDTO created = schedule();
        MeetingResponseDTO canceled = service.cancelMeeting(created.getId(), president.getEmail(), "  Sala indisponível  ");
        assertEquals(MeetingStatus.CANCELED, canceled.getStatus());
        assertEquals("Sala indisponível", canceled.getCancelReason());
        verify(mail).sendMeetingCanceledEmail(eq(member.getEmail()), eq("Bruno"), any(), eq("Ana"), eq("Sala indisponível"));
        verify(mail, never()).sendMeetingCanceledEmail(eq(president.getEmail()), any(), any(), any(), any());
    }

    @Test
    void editingEmailsWhatChangedAndInvitesOnlyTheNewGuests() {
        User late = user(5, "Eva");
        join(late, CommitteeRole.MEMBER);
        LocalDateTime start = LocalDateTime.now().plusDays(1).withHour(16).withMinute(0).withSecond(0).withNano(0);
        MeetingRequestDTO dto = request(start, start.plusHours(1));
        dto.setInvitedUserIds(List.of(member.getId()));
        MeetingResponseDTO created = service.createMeeting(10L, president.getEmail(), dto);

        MeetingRequestDTO edit = request(start.plusHours(1), start.plusHours(2));
        edit.setLocation("Sala 5");
        edit.setInvitedUserIds(List.of(member.getId(), late.getId()));
        service.updateMeeting(created.getId(), president.getEmail(), edit);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<String[]>> changes = ArgumentCaptor.forClass(List.class);
        verify(mail).sendMeetingChangedEmail(eq(member.getEmail()), eq("Bruno"), any(), eq("Ana"), changes.capture());
        assertEquals(List.of("Horário", "Local"), changes.getValue().stream().map(row -> row[0]).toList());
        verify(mail).sendMeetingInvitationEmail(eq(late.getEmail()), eq("Eva"), any(), eq("Ana"));
        verify(mail, never()).sendMeetingChangedEmail(eq(late.getEmail()), any(), any(), any(), any());

        clearInvocations(mail);
        service.updateMeeting(created.getId(), president.getEmail(), edit);
        verify(mail, never()).sendMeetingChangedEmail(any(), any(), any(), any(), any());
    }

    @Test
    void aGuestWhoAlreadyEnteredCannotBeRemovedFromTheMeeting() {
        MeetingResponseDTO created = schedule();
        Meeting meeting = startNow(created);
        attendance.registerEntry(created.getId(), member.getId(), member.getEmail());
        MeetingRequestDTO edit = request(meeting.getStartsAt(), meeting.getEndsAt());
        edit.setInvitedUserIds(List.of());
        assertThrows(IllegalStateException.class, () -> service.updateMeeting(created.getId(), president.getEmail(), edit));
    }

    // Incremento 3: minutes, votes and individual report.

    private Meeting endNow(MeetingResponseDTO created) {
        Meeting meeting = meetings.get(created.getId());
        meeting.setStartsAt(LocalDateTime.now().minusHours(3));
        meeting.setEndsAt(LocalDateTime.now().minusHours(1));
        return meeting;
    }

    private MeetingParticipant enter(Long meetingId, User user) {
        MeetingParticipant row = participants.stream()
            .filter(p -> p.getMeeting().getId().equals(meetingId) && p.getUser().getId().equals(user.getId())).findFirst().orElseThrow();
        row.setEnteredAt(LocalDateTime.now().minusHours(2));
        return row;
    }

    private MinutesRequestDTO text(String topics, String decisions) {
        MinutesRequestDTO dto = new MinutesRequestDTO();
        dto.setTopics(topics); dto.setDecisions(decisions);
        return dto;
    }

    private MinutesAnswerDTO reply(boolean approved, String reason) {
        MinutesAnswerDTO dto = new MinutesAnswerDTO();
        dto.setApproved(approved); dto.setReason(reason);
        return dto;
    }

    private PollRequestDTO question(String text) {
        PollRequestDTO dto = new PollRequestDTO();
        dto.setQuestion(text);
        return dto;
    }

    private PollRequestDTO question(String text, boolean secret, boolean allowVoteChange, boolean showPartialResult) {
        PollRequestDTO dto = question(text);
        dto.setSecret(secret); dto.setAllowVoteChange(allowVoteChange); dto.setShowPartialResult(showPartialResult);
        return dto;
    }

    private PollVoteDTO vote(VoteChoice choice, String justification) {
        PollVoteDTO dto = new PollVoteDTO();
        dto.setChoice(choice); dto.setJustification(justification);
        return dto;
    }

    @Test
    void minutesAreWrittenAfterTheMeetingAndApprovedByThePresentPeople() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        assertThrows(IllegalStateException.class, () -> minutesService.saveDraft(id, president.getEmail(), text("Contas", null)));
        endNow(created);
        assertThrows(SecurityException.class, () -> minutesService.saveDraft(id, member.getEmail(), text("Contas", null)));
        enter(id, president);
        assertEquals(MinutesStatus.DRAFT, minutesService.saveDraft(id, president.getEmail(), text("Contas", null)).getStatus());
        assertNull(minutesService.get(id, member.getEmail()).getTopics());
        IllegalStateException alone = assertThrows(IllegalStateException.class,
            () -> minutesService.submit(id, president.getEmail(), text("Contas", "Aprovar")));
        assertEquals("Não dá para enviar: ninguém além de você registrou entrada nesta reunião.", alone.getMessage());

        enter(id, member); enter(id, outsider);
        assertThrows(IllegalStateException.class, () -> minutesService.submit(id, president.getEmail(), text("Contas", " ")));
        MinutesResponseDTO sent = minutesService.submit(id, president.getEmail(), text("Contas", "Aprovar"));
        assertEquals(MinutesStatus.IN_APPROVAL, sent.getStatus());
        assertEquals(3, sent.getTotalPending());
        verify(mail, times(2)).sendMinutesForApprovalEmail(anyString(), anyString(), any(), eq("Ana"), any());
        assertTrue(service.getMeeting(id, member.getEmail()).isMinutesToAnswer());

        assertThrows(IllegalStateException.class, () -> attendance.resetAttendance(id, member.getId(), president.getEmail()));
        assertThrows(IllegalStateException.class, () -> minutesService.answer(id, member.getEmail(), reply(false, " ")));
        minutesService.answer(id, member.getEmail(), reply(true, null));
        minutesService.answer(id, outsider.getEmail(), reply(false, "Falta a sala."));
        assertThrows(IllegalStateException.class, () -> minutesService.answer(id, member.getEmail(), reply(false, "Mudei.")));
        assertFalse(service.getMeeting(id, member.getEmail()).isMinutesToAnswer());

        MinutesResponseDTO tie = minutesService.close(id, president.getEmail());
        assertEquals(MinutesStatus.REJECTED, tie.getStatus());
        assertEquals("Falta a sala.", tie.getAnswers().stream().filter(a -> Boolean.FALSE.equals(a.approved())).findFirst().orElseThrow().reason());
        assertThrows(IllegalStateException.class, () -> minutesService.saveDraft(id, president.getEmail(), text("x", "y")));

        MinutesResponseDTO again = minutesService.submit(id, president.getEmail(), text("Contas", "Aprovar e reservar a sala"));
        assertEquals(0, again.getTotalApproved() + again.getTotalRejected());
        assertEquals(1, again.getVersions().size());
        MinutesResponseDTO.Version first = again.getVersions().get(0);
        assertEquals(1, first.number());
        assertEquals("Aprovar", first.decisions());
        assertEquals(1, first.totalApproved());
        assertEquals(1, first.totalRejected());
        assertEquals(1, first.totalPending());
        assertEquals(2, first.answers().size());
        MinutesResponseDTO.Version seenByMember = minutesService.get(id, outsider.getEmail()).getVersions().get(0);
        assertNull(seenByMember.answers());
        assertEquals("Falta a sala.", seenByMember.myAnswer().reason());
        minutesService.answer(id, member.getEmail(), reply(true, null));
        assertEquals(MinutesStatus.APPROVED, minutesService.close(id, president.getEmail()).getStatus());
        verify(mail, times(3)).sendMinutesApprovedEmail(anyString(), anyString(), any(), eq("1 aprovou, 0 reprovaram, 2 sem resposta."),
            eq("A maioria de quem respondeu aprovou."), any());
        assertThrows(IllegalStateException.class, () -> minutesService.submit(id, president.getEmail(), text("a", "b")));
    }

    @Test
    void thePresidentAnswersTooAndTheTieFollowsTheRuleChosenWhenSending() {
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        endNow(created);
        enter(id, president); enter(id, member);
        MinutesRequestDTO body = text("Contas", "Aprovar");
        body.setTieApproves(true);
        MinutesResponseDTO sent = minutesService.submit(id, president.getEmail(), body);
        assertTrue(sent.isTieApproves());
        assertTrue(sent.isCanAnswer());
        assertEquals(2, sent.getTotalPending());
        minutesService.answer(id, president.getEmail(), reply(true, null));
        minutesService.answer(id, member.getEmail(), reply(false, "Falta o valor."));
        MinutesResponseDTO closed = minutesService.close(id, president.getEmail());
        assertEquals(MinutesStatus.APPROVED, closed.getStatus());
        assertNotNull(closed.getAnswers().get(0).respondedAt());
        verify(mail, times(2)).sendMinutesApprovedEmail(anyString(), anyString(), any(),
            eq("1 aprovou, 1 reprovou, 0 sem resposta."), eq("Houve empate, e a regra escolhida no envio aprova a ata."), any());
    }

    @Test
    void votesAreForPresentPeopleAndTheResultAppearsAfterClosing() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        assertThrows(IllegalStateException.class, () -> pollService.open(id, president.getEmail(), question("Antes?")));
        Meeting meeting = startNow(created);
        assertThrows(SecurityException.class, () -> pollService.open(id, member.getEmail(), question("Pode?")));
        Long first = pollService.open(id, president.getEmail(), question("Aprovar o orçamento?")).get(0).getId();
        assertThrows(IllegalStateException.class, () -> pollService.vote(id, first, member.getEmail(), vote(VoteChoice.YES, null)));

        enter(id, president); enter(id, member); enter(id, outsider);
        pollService.vote(id, first, member.getEmail(), vote(VoteChoice.YES, "não vale"));
        assertThrows(IllegalStateException.class, () -> pollService.vote(id, first, member.getEmail(), vote(VoteChoice.NO, null)));
        PollResponseDTO live = pollService.vote(id, first, outsider.getEmail(), vote(VoteChoice.ABSTAIN, " Sem dados. ")).get(0);
        assertNull(live.getYes());
        assertEquals("Sem dados.", live.getMyVote().justification());
        PollResponseDTO forPresident = pollService.list(id, president.getEmail()).get(0);
        assertEquals(1, forPresident.getYes());
        assertEquals(1, forPresident.getNotVoted().size());
        assertNull(forPresident.getVotes().get(0).justification());
        assertEquals(PollResult.APPROVED, pollService.close(id, first, president.getEmail()).get(0).getResult());
        assertThrows(IllegalStateException.class, () -> pollService.vote(id, first, president.getEmail(), vote(VoteChoice.NO, null)));

        Long second = pollService.open(id, president.getEmail(), question("Trocar o horário?")).get(1).getId();
        pollService.vote(id, second, member.getEmail(), vote(VoteChoice.YES, null));
        pollService.vote(id, second, outsider.getEmail(), vote(VoteChoice.NO, null));
        pollService.open(id, president.getEmail(), question("Sem ninguém?"));
        meeting.setEndsAt(LocalDateTime.now().minusMinutes(1));
        List<PollResponseDTO> after = pollService.list(id, member.getEmail());
        assertTrue(after.get(1).isClosedAutomatically());
        assertEquals(PollResult.TIE, after.get(1).getResult());
        assertEquals(PollResult.NO_VOTES, after.get(2).getResult());
        assertThrows(IllegalStateException.class, () -> pollService.open(id, president.getEmail(), question("Tarde?")));
    }

    private List<String> names(List<PollResponseDTO.Person> people) {
        return people.stream().map(PollResponseDTO.Person::userName).toList();
    }

    @Test
    void whoLeftNoLongerVotesAndTheCountsFollowWhoIsInsideOrWasAtTheClose() {
        join(outsider, CommitteeRole.MEMBER);
        User eva = user(5, "Eva"); join(eva, CommitteeRole.MEMBER);
        User fabio = user(6, "Fabio"); join(fabio, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        for (User u : List.of(president, member, outsider, eva)) enter(id, u);
        Long first = pollService.open(id, president.getEmail(), question("Aprovar o orçamento?")).get(0).getId();

        // Bruno votes and leaves, Caio leaves without voting; both exits ten minutes ago.
        pollService.vote(id, first, member.getEmail(), vote(VoteChoice.YES, null));
        attendance.registerExit(id, member.getId(), member.getEmail());
        attendance.registerExit(id, outsider.getId(), outsider.getEmail());
        participants.stream().filter(p -> p.getMeeting().getId().equals(id) && p.getLeftAt() != null)
            .forEach(p -> p.setLeftAt(LocalDateTime.now().minusMinutes(10)));

        // The exit is checked before the vote already given.
        String left = "Você registrou saída da reunião e não pode mais votar.";
        assertEquals(left, assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, first, outsider.getEmail(), vote(VoteChoice.NO, null))).getMessage());
        assertEquals(left, assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, first, member.getEmail(), vote(VoteChoice.NO, null))).getMessage());
        assertEquals("Só quem registrou entrada na reunião pode votar.", assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, first, fabio.getEmail(), vote(VoteChoice.NO, null))).getMessage());
        assertFalse(pollService.list(id, outsider.getEmail()).get(0).isCanVote());
        assertTrue(pollService.list(id, eva.getEmail()).get(0).isCanVote());

        // Open: Bruno counts because he voted, Ana and Eva because they are inside, each once; Caio does not count.
        PollResponseDTO open = pollService.list(id, president.getEmail()).get(0);
        assertEquals(1, open.getTotalVotes());
        assertEquals(3, open.getEligible());
        assertEquals(List.of("Ana", "Eva"), names(open.getNotVoted()));
        pollService.vote(id, first, eva.getEmail(), vote(VoteChoice.NO, null));
        assertEquals(3, pollService.list(id, president.getEmail()).get(0).getEligible());

        // Closed by the president five minutes ago: Fabio enters after the close and does not count.
        pollService.close(id, first, president.getEmail());
        polls.stream().filter(p -> p.getId().equals(first)).findFirst().orElseThrow().setClosedAt(LocalDateTime.now().minusMinutes(5));
        attendance.registerEntry(id, fabio.getId(), fabio.getEmail());
        PollResponseDTO closed = pollService.list(id, president.getEmail()).get(0);
        assertEquals(2, closed.getTotalVotes());
        assertEquals(3, closed.getEligible());
        assertEquals(List.of("Ana"), names(closed.getNotVoted()));

        // Ending the meeting records the exits at the closing instant, so who was inside still counts (1 of 3, not 1 of 1).
        Long second = pollService.open(id, president.getEmail(), question("Trocar o horário?")).get(1).getId();
        pollService.vote(id, second, president.getEmail(), vote(VoteChoice.YES, null));
        assertTrue(pollService.list(id, fabio.getEmail()).get(1).isCanVote());
        service.endMeeting(id, president.getEmail());
        PollResponseDTO ended = pollService.list(id, member.getEmail()).get(1);
        assertTrue(ended.isClosedAutomatically());
        assertEquals(1, ended.getTotalVotes());
        assertEquals(3, ended.getEligible());
        assertEquals(List.of("Eva", "Fabio"), names(ended.getNotVoted()));
        assertEquals(3, pollService.list(id, member.getEmail()).get(0).getEligible());
    }

    @Test
    void aSecretVoteNeverShowsWhoVotedWhatNorTheCountBeforeTheClose() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        for (User u : List.of(president, member, outsider)) enter(id, u);
        assertEquals("A votação secreta não mostra o resultado parcial.", assertThrows(IllegalStateException.class,
            () -> pollService.open(id, president.getEmail(), question("Eleger a chapa?", true, false, true))).getMessage());
        assertTrue(polls.isEmpty());
        Long poll = pollService.open(id, president.getEmail(), question("Eleger a chapa?", true, false, false)).get(0).getId();
        pollService.vote(id, poll, member.getEmail(), vote(VoteChoice.YES, null));
        PollResponseDTO mine = pollService.vote(id, poll, outsider.getEmail(), vote(VoteChoice.ABSTAIN, "Sou da chapa.")).get(0);

        // No justification in a secret vote, and the voter still sees the own vote.
        assertTrue(mine.isSecret());
        assertEquals(VoteChoice.ABSTAIN, mine.getMyVote().choice());
        assertNull(mine.getMyVote().justification());
        assertTrue(votes.stream().allMatch(v -> v.getJustification() == null));

        // Open: not even the president sees the count or who voted what, only how many voted and who is missing.
        PollResponseDTO forPresident = pollService.list(id, president.getEmail()).get(0);
        assertEquals(2, forPresident.getTotalVotes());
        assertEquals(3, forPresident.getEligible());
        assertNull(forPresident.getYes());
        assertNull(forPresident.getNo());
        assertNull(forPresident.getAbstain());
        assertNull(forPresident.getVotes());
        assertEquals(List.of("Ana"), names(forPresident.getNotVoted()));
        assertNull(pollService.list(id, member.getEmail()).get(0).getNotVoted());

        // Closed: the result and the counts for everyone, still without who voted what.
        PollResponseDTO closed = pollService.close(id, poll, president.getEmail()).get(0);
        assertEquals(PollResult.APPROVED, closed.getResult());
        assertEquals(1, closed.getYes());
        assertEquals(0, closed.getNo());
        assertEquals(1, closed.getAbstain());
        assertNull(closed.getVotes());
        PollResponseDTO forMember = pollService.list(id, member.getEmail()).get(0);
        assertNull(forMember.getVotes());
        assertEquals(VoteChoice.YES, forMember.getMyVote().choice());
        assertEquals(List.of("Ana"), names(forMember.getNotVoted()));
    }

    @Test
    void aVoteChangesWhileOpenOnlyWhenThePollAllowsItAndKeepsTheSameRow() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        for (User u : List.of(president, member, outsider)) enter(id, u);
        Long fixed = pollService.open(id, president.getEmail(), question("Aprovar a pauta?")).get(0).getId();
        Long free = pollService.open(id, president.getEmail(), question("Trocar o horário?", false, true, false)).get(1).getId();

        // Without the option, the vote stays as it was.
        pollService.vote(id, fixed, member.getEmail(), vote(VoteChoice.YES, null));
        assertFalse(pollService.list(id, member.getEmail()).get(0).isCanVote());
        assertEquals("Você já votou nesta votação. O voto não pode ser trocado.", assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, fixed, member.getEmail(), vote(VoteChoice.NO, null))).getMessage());

        // With it, the same row changes and the justification goes away with the abstention.
        pollService.vote(id, free, member.getEmail(), vote(VoteChoice.ABSTAIN, "Preciso ver a sala."));
        PollVote row = votes.stream().filter(v -> v.getPoll().getId().equals(free)).findFirst().orElseThrow();
        assertTrue(pollService.list(id, member.getEmail()).get(1).isCanVote());
        PollResponseDTO changed = pollService.vote(id, free, member.getEmail(), vote(VoteChoice.NO, "ignorada")).get(1);
        assertEquals(VoteChoice.NO, changed.getMyVote().choice());
        assertNull(changed.getMyVote().justification());
        assertEquals(List.of(row), votes.stream().filter(v -> v.getPoll().getId().equals(free)).toList());
        assertEquals("Esse já é o seu voto.", assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, free, member.getEmail(), vote(VoteChoice.NO, null))).getMessage());
        PollResponseDTO forPresident = pollService.list(id, president.getEmail()).get(1);
        assertEquals(1, forPresident.getTotalVotes());
        assertEquals(1, forPresident.getNo());
        assertEquals(0, forPresident.getAbstain());

        // One audit line for the change, without the choice.
        ArgumentCaptor<AuditLog> logs = ArgumentCaptor.forClass(AuditLog.class);
        verify(audit, atLeastOnce()).save(logs.capture());
        List<String> changes = logs.getAllValues().stream().filter(log -> "MEETING_POLL_VOTE_CHANGED".equals(log.getAction()))
            .map(AuditLog::getDetails).toList();
        assertEquals(1, changes.size());
        assertTrue(changes.get(0).endsWith(" | Votação ID: " + free), changes.get(0));

        // Who left no longer changes, and after the close nobody does.
        attendance.registerExit(id, member.getId(), member.getEmail());
        assertEquals("Você registrou saída da reunião e não pode mais votar.", assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, free, member.getEmail(), vote(VoteChoice.YES, null))).getMessage());
        pollService.vote(id, free, outsider.getEmail(), vote(VoteChoice.YES, null));
        pollService.close(id, free, president.getEmail());
        assertFalse(pollService.list(id, outsider.getEmail()).get(1).isCanVote());
        assertEquals("Esta votação já foi encerrada.", assertThrows(IllegalStateException.class,
            () -> pollService.vote(id, free, outsider.getEmail(), vote(VoteChoice.NO, null))).getMessage());
    }

    @Test
    void thePartialResultShowsOnlyTheNumbersToTheOthersWhileOpen() {
        join(outsider, CommitteeRole.MEMBER);
        MeetingResponseDTO created = schedule();
        Long id = created.getId();
        startNow(created);
        for (User u : List.of(president, member, outsider)) enter(id, u);
        Long hidden = pollService.open(id, president.getEmail(), question("Aprovar a pauta?")).get(0).getId();
        Long partial = pollService.open(id, president.getEmail(), question("Trocar o horário?", false, false, true)).get(1).getId();
        pollService.vote(id, hidden, member.getEmail(), vote(VoteChoice.YES, null));
        pollService.vote(id, partial, member.getEmail(), vote(VoteChoice.NO, null));

        List<PollResponseDTO> forOutsider = pollService.list(id, outsider.getEmail());
        assertNull(forOutsider.get(0).getYes());
        PollResponseDTO numbers = forOutsider.get(1);
        assertTrue(numbers.isShowPartialResult());
        assertEquals(0, numbers.getYes());
        assertEquals(1, numbers.getNo());
        assertEquals(0, numbers.getAbstain());
        assertNull(numbers.getVotes());
        assertNull(numbers.getNotVoted());
        assertNull(numbers.getResult());

        // The president keeps the names live; the others see them after the close.
        assertEquals("Bruno", pollService.list(id, president.getEmail()).get(1).getVotes().get(0).userName());
        pollService.close(id, partial, president.getEmail());
        assertEquals("Bruno", pollService.list(id, outsider.getEmail()).get(1).getVotes().get(0).userName());
    }

    @Test
    void reportShowsOnlyTheMeetingsWhereTheUserEntered() {
        MeetingResponseDTO first = schedule();
        MeetingResponseDTO second = schedule();
        endNow(first); endNow(second);
        MeetingParticipant withExit = enter(first.getId(), member);
        withExit.setLeftAt(withExit.getEnteredAt().plusMinutes(45));
        enter(second.getId(), member);

        AttendanceReportDTO report = reportService.report(member.getEmail(), null, null, null, null);
        assertEquals(2, report.getTotalMeetings());
        assertEquals(45, report.getTotalMinutes());
        assertTrue(report.isMissingExit());
        assertEquals(1, report.getTotalCommittees());
        assertEquals(0, reportService.report(president.getEmail(), null, null, null, null).getTotalMeetings());
        LocalDate today = LocalDate.now();
        assertEquals(0, reportService.report(member.getEmail(), today.plusDays(1), today.plusDays(2), null, null).getTotalMeetings());
        assertEquals(0, reportService.report(member.getEmail(), null, null, null, 99L).getTotalMeetings());
        assertThrows(IllegalStateException.class, () -> reportService.report(member.getEmail(), today, today.minusDays(1), null, null));
    }

    private OrganizationMember belongs(User user, Organization organization, OrganizationMember.OrganizationRole role) {
        OrganizationMember row = new OrganizationMember();
        row.setUser(user); row.setOrganization(organization); row.setRole(role);
        return row;
    }

    @Test
    void reportShowsTheOrganizationOfEachMeetingAndFiltersByIt() {
        MeetingResponseDTO first = schedule();
        endNow(first);
        enter(first.getId(), member);
        // Bruno also entered a meeting of a committee of another organization, where he no longer takes part.
        Organization other = new Organization(); other.setId(2L); other.setName("Atlética"); other.setOwner(owner); other.setApproved(true);
        when(orgRepo.findById(2L)).thenReturn(Optional.of(other));
        Committee games = new Committee("Jogos", null, other); games.setId(20L);
        Meeting game = new Meeting(); game.setId(300L); game.setTitle("Tabela"); game.setCommittee(games);
        game.setStartsAt(LocalDateTime.now().minusDays(2)); game.setEndsAt(LocalDateTime.now().minusDays(2).plusHours(1));
        MeetingParticipant played = new MeetingParticipant(game, member);
        played.setEnteredAt(game.getStartsAt());
        participants.add(played);

        AttendanceReportDTO all = reportService.report(member.getEmail(), null, null, null, null);
        assertEquals(2, all.getTotalMeetings());
        assertEquals(List.of("Atlética", "Equipe"), all.getOrganizations().stream().map(AttendanceReportDTO.OrganizationOption::organizationName).toList());
        assertEquals(1L, all.getRows().get(0).organizationId());
        assertEquals("Equipe", all.getRows().get(0).organizationName());
        assertTrue(all.getRows().get(0).accessible());
        assertEquals("Atlética", all.getRows().get(1).organizationName());
        assertFalse(all.getRows().get(1).accessible());
        AttendanceReportDTO.CommitteeOption option = all.getCommittees().stream().filter(c -> c.committeeId().equals(20L)).findFirst().orElseThrow();
        assertEquals(2L, option.organizationId());
        assertEquals("Atlética", option.organizationName());

        AttendanceReportDTO filtered = reportService.report(member.getEmail(), null, null, 2L, null);
        assertEquals(2L, filtered.getOrganizationId());
        assertEquals(List.of("Tabela"), filtered.getRows().stream().map(AttendanceReportDTO.Row::title).toList());
        // The filter options do not shrink with the chosen organization.
        assertEquals(2, filtered.getOrganizations().size());
        assertEquals(2, filtered.getCommittees().size());
        assertEquals(0, reportService.report(member.getEmail(), null, null, 2L, 10L).getTotalMeetings());
        assertEquals(0, reportService.report(member.getEmail(), null, null, 99L, null).getTotalMeetings());
    }

    @Test
    void reportKeepsTheMeetingOfACommitteeTheUserLeftButItNoLongerOpens() {
        MeetingResponseDTO first = schedule();
        MeetingResponseDTO second = schedule();
        endNow(first); endNow(second);
        enter(first.getId(), member); enter(second.getId(), member);

        clearInvocations(memberRepo);
        List<AttendanceReportDTO.Row> inside = reportService.report(member.getEmail(), null, null, null, null).getRows();
        assertTrue(inside.get(0).accessible());
        assertTrue(inside.get(1).accessible());
        // Two meetings of the same committee ask the viewer rule only once.
        verify(memberRepo, times(1)).findByUserIdAndCommitteeId(member.getId(), 10L);

        memberships.remove(member.getId());
        List<AttendanceReportDTO.Row> outside = reportService.report(member.getEmail(), null, null, null, null).getRows();
        assertEquals(2, outside.size());
        assertFalse(outside.get(0).accessible());
        assertFalse(outside.get(1).accessible());
        // The flag follows the rule of the meeting itself.
        assertThrows(SecurityException.class, () -> service.getMeeting(first.getId(), member.getEmail()));

        // A leader of the organization opens the meeting without being in the committee.
        MeetingParticipant visit = new MeetingParticipant(meetings.get(first.getId()), owner);
        visit.setEnteredAt(LocalDateTime.now().minusHours(2));
        participants.add(visit);
        assertTrue(reportService.report(owner.getEmail(), null, null, null, null).getRows().get(0).accessible());
        assertEquals(first.getId(), service.getMeeting(first.getId(), owner.getEmail()).getId());
    }

    @Test
    void reportListsWhereTheUserTakesPartToday() {
        Organization team = committee.getOrganization();
        Organization waiting = new Organization(); waiting.setId(3L); waiting.setName("Aguardando"); waiting.setOwner(member);
        when(orgMembers.findByUserId(member.getId())).thenReturn(List.of(
            belongs(member, waiting, OrganizationMember.OrganizationRole.ORG_OWNER), belongs(member, team, OrganizationMember.OrganizationRole.MEMBER)));
        when(orgMembers.findByUserId(president.getId())).thenReturn(List.of(belongs(president, team, OrganizationMember.OrganizationRole.ORG_SUBOWNER)));

        // Without any entry there is no meeting, but the report still tells where the user takes part.
        AttendanceReportDTO report = reportService.report(member.getEmail(), null, null, null, null);
        assertEquals(0, report.getTotalMeetings());
        assertEquals(1, report.getMemberships().size());
        AttendanceReportDTO.OrganizationMembership mine = report.getMemberships().get(0);
        assertEquals(1L, mine.organizationId());
        assertEquals("Equipe", mine.organizationName());
        assertEquals("MEMBER", mine.role());
        assertEquals(List.of(new AttendanceReportDTO.CommitteeMembership(10L, "Eventos", "MEMBER")), mine.committees());

        AttendanceReportDTO.OrganizationMembership led = reportService.report(president.getEmail(), null, null, null, null).getMemberships().get(0);
        assertEquals("ORG_SUBOWNER", led.role());
        assertEquals("COMMITTEE_ADMIN", led.committees().get(0).role());

        // The owner leads the organization without taking part in a committee.
        AttendanceReportDTO.OrganizationMembership owned = reportService.report(owner.getEmail(), null, null, null, null).getMemberships().get(0);
        assertEquals("ORG_OWNER", owned.role());
        assertTrue(owned.committees().isEmpty());

        // Leaving the committee takes it out of the list; the filters do not change the list.
        memberships.remove(member.getId());
        assertTrue(reportService.report(member.getEmail(), null, null, 99L, 99L).getMemberships().get(0).committees().isEmpty());
        assertTrue(reportService.report(outsider.getEmail(), null, null, null, null).getMemberships().isEmpty());
    }
}
