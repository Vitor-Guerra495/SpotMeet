package com.spotmeet.backend.service;

import com.spotmeet.backend.dto.AttendanceReportDTO;
import com.spotmeet.backend.dto.AttendanceReportDTO.CommitteeMembership;
import com.spotmeet.backend.dto.AttendanceReportDTO.CommitteeOption;
import com.spotmeet.backend.dto.AttendanceReportDTO.OrganizationMembership;
import com.spotmeet.backend.dto.AttendanceReportDTO.OrganizationOption;
import com.spotmeet.backend.dto.AttendanceReportDTO.Row;
import com.spotmeet.backend.model.Committee;
import com.spotmeet.backend.model.CommitteeMember.CommitteeMembershipStatus;
import com.spotmeet.backend.model.Meeting;
import com.spotmeet.backend.model.MeetingParticipant;
import com.spotmeet.backend.model.Organization;
import com.spotmeet.backend.model.User;
import com.spotmeet.backend.repository.CommitteeMemberRepository;
import com.spotmeet.backend.repository.MeetingParticipantRepository;
import com.spotmeet.backend.repository.OrganizationMemberRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Individual report of the authenticated user.
 *
 * Rules:
 *   - A meeting counts when the user registered an entry; the user always comes from the token.
 *   - Optional filters: period (start date of the meeting, both days included), organization and committee.
 *   - The time is the difference between entry and exit; without exit there is no time.
 *   - A meeting stays in the report after the user leaves the committee, but it can no longer be opened.
 *   - The memberships are the approved organizations and the active committees of the user today.
 */
@Service
public class AttendanceReportService {

    @Autowired private MeetingParticipantRepository participantRepo;
    @Autowired private OrganizationMemberRepository organizationMemberRepo;
    @Autowired private CommitteeMemberRepository committeeMemberRepo;
    @Autowired private MeetingAccess access;

    @Transactional(readOnly = true)
    public AttendanceReportDTO report(String email, LocalDate from, LocalDate to, Long organizationId, Long committeeId) {
        if (from != null && to != null && to.isBefore(from)) {
            throw new IllegalStateException("A data final não pode ser antes da data inicial.");
        }
        User user = access.findUser(email);
        List<MeetingParticipant> entered = participantRepo.findEnteredByUser(user.getId());

        // The filters list every organization and committee where the user registered an entry, whatever the period.
        Map<Long, OrganizationOption> organizations = new LinkedHashMap<>();
        Map<Long, CommitteeOption> committees = new LinkedHashMap<>();
        for (MeetingParticipant p : entered) {
            Committee c = p.getMeeting().getCommittee();
            Organization o = c.getOrganization();
            organizations.putIfAbsent(o.getId(), new OrganizationOption(o.getId(), o.getName()));
            committees.putIfAbsent(c.getId(), new CommitteeOption(c.getId(), c.getName(), o.getId(), o.getName()));
        }

        // The viewer rule reads the database, so it runs once for each committee.
        Map<Long, Boolean> accessible = new HashMap<>();
        List<Row> rows = entered.stream().filter(p -> {
            Meeting m = p.getMeeting();
            LocalDate day = m.getStartsAt().toLocalDate();
            return (from == null || !day.isBefore(from)) && (to == null || !day.isAfter(to))
                && (organizationId == null || m.getCommittee().getOrganization().getId().equals(organizationId))
                && (committeeId == null || m.getCommittee().getId().equals(committeeId));
        }).map(p -> {
            Meeting m = p.getMeeting();
            Committee c = m.getCommittee();
            Organization o = c.getOrganization();
            Long minutes = p.getLeftAt() == null ? null : Duration.between(p.getEnteredAt(), p.getLeftAt()).toMinutes();
            boolean open = accessible.computeIfAbsent(c.getId(), id -> access.canView(user, c));
            return new Row(m.getId(), m.getTitle(), c.getId(), c.getName(), o.getId(), o.getName(), m.getStartsAt(),
                p.getEnteredAt(), p.getLeftAt(), minutes, open);
        }).toList();

        List<OrganizationOption> organizationOptions = organizations.values().stream()
                .sorted(Comparator.comparing(OrganizationOption::organizationName, String.CASE_INSENSITIVE_ORDER)).toList();
        List<CommitteeOption> committeeOptions = committees.values().stream()
                .sorted(Comparator.comparing(CommitteeOption::committeeName, String.CASE_INSENSITIVE_ORDER)).toList();
        return new AttendanceReportDTO(from, to, organizationId, committeeId, rows, organizationOptions, committeeOptions, memberships(user));
    }

    // Where the user takes part today, whatever the filters: each approved organization with the active committees inside it.
    private List<OrganizationMembership> memberships(User user) {
        Map<Long, List<CommitteeMembership>> byOrganization = new HashMap<>();
        committeeMemberRepo.findByUserIdAndStatus(user.getId(), CommitteeMembershipStatus.ACTIVE).forEach(m -> {
            Committee c = m.getCommittee();
            byOrganization.computeIfAbsent(c.getOrganization().getId(), id -> new ArrayList<>())
                .add(new CommitteeMembership(c.getId(), c.getName(), m.getRole().name()));
        });
        byOrganization.values().forEach(list -> list.sort(Comparator.comparing(CommitteeMembership::committeeName, String.CASE_INSENSITIVE_ORDER)));
        return organizationMemberRepo.findByUserId(user.getId()).stream()
                .filter(m -> m.getOrganization().isApproved())
                .map(m -> new OrganizationMembership(m.getOrganization().getId(), m.getOrganization().getName(), m.getRole().name(),
                    byOrganization.getOrDefault(m.getOrganization().getId(), List.of())))
                .sorted(Comparator.comparing(OrganizationMembership::organizationName, String.CASE_INSENSITIVE_ORDER)).toList();
    }
}
