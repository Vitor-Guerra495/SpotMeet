package com.spotmeet.backend.dto;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Individual report: meetings where the user registered an entry, in the chosen period, organization and committee,
 * and the organizations and committees the user takes part in today.
 * A meeting without exit has no time and does not count in totalMinutes.
 */
public class AttendanceReportDTO {

    /** accessible: the user can still open the meeting (active member of the committee or leader of the organization). */
    public record Row(Long meetingId, String title, Long committeeId, String committeeName, Long organizationId, String organizationName,
                      LocalDateTime startsAt, LocalDateTime enteredAt, LocalDateTime leftAt, Long durationMinutes, boolean accessible) {}

    public record OrganizationOption(Long organizationId, String organizationName) {}

    public record CommitteeOption(Long committeeId, String committeeName, Long organizationId, String organizationName) {}

    /** Active committee of the user, with the role in it (COMMITTEE_ADMIN or MEMBER). */
    public record CommitteeMembership(Long committeeId, String committeeName, String role) {}

    /** Approved organization of the user, with the role in it and the active committees of the user inside it. */
    public record OrganizationMembership(Long organizationId, String organizationName, String role, List<CommitteeMembership> committees) {}

    private final LocalDate from;
    private final LocalDate to;
    private final Long organizationId;
    private final Long committeeId;
    private final int totalMeetings;
    private final long totalMinutes;
    private final int totalCommittees;
    private final boolean missingExit;
    private final List<Row> rows;
    private final List<OrganizationOption> organizations;
    private final List<CommitteeOption> committees;
    private final List<OrganizationMembership> memberships;

    public AttendanceReportDTO(LocalDate from, LocalDate to, Long organizationId, Long committeeId, List<Row> rows,
                               List<OrganizationOption> organizations, List<CommitteeOption> committees, List<OrganizationMembership> memberships) {
        this.from = from;
        this.to = to;
        this.organizationId = organizationId;
        this.committeeId = committeeId;
        this.rows = rows;
        this.organizations = organizations;
        this.committees = committees;
        this.memberships = memberships;
        this.totalMeetings = rows.size();
        this.totalMinutes = rows.stream().filter(r -> r.durationMinutes() != null).mapToLong(Row::durationMinutes).sum();
        this.totalCommittees = (int) rows.stream().map(Row::committeeId).distinct().count();
        this.missingExit = rows.stream().anyMatch(r -> r.durationMinutes() == null);
    }

    public LocalDate getFrom() { return from; }
    public LocalDate getTo() { return to; }
    public Long getOrganizationId() { return organizationId; }
    public Long getCommitteeId() { return committeeId; }
    public int getTotalMeetings() { return totalMeetings; }
    public long getTotalMinutes() { return totalMinutes; }
    public int getTotalCommittees() { return totalCommittees; }
    public boolean isMissingExit() { return missingExit; }
    public List<Row> getRows() { return rows; }
    public List<OrganizationOption> getOrganizations() { return organizations; }
    public List<CommitteeOption> getCommittees() { return committees; }
    public List<OrganizationMembership> getMemberships() { return memberships; }
}
