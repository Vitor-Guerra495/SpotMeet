package com.spotmeet.backend.model;

import jakarta.persistence.*;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import java.time.LocalDateTime;

/**
 * A rejected version of the minutes, kept when the president sends the corrected text.
 * It stores the text of that round, its dates, the tie rule and the totals; the answers are in MinutesVersionAnswer.
 */
@Entity
@Table(name = "minutes_versions")
public class MinutesVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "minutes_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private MeetingMinutes minutes;

    @Column(name = "version_number", nullable = false)
    private int number;

    @Column(length = 4000)
    private String topics;

    @Column(length = 4000)
    private String decisions;

    @Column(length = 2000)
    private String notes;

    @Column(name = "submitted_at")
    private LocalDateTime submittedAt;

    @Column(name = "closed_at")
    private LocalDateTime closedAt;

    @Column(name = "replaced_at", nullable = false)
    private LocalDateTime replacedAt;

    @Column(name = "tie_approves", nullable = false)
    private boolean tieApproves;

    @Column(nullable = false)
    private int approvals;

    @Column(nullable = false)
    private int rejections;

    @Column(nullable = false)
    private int pending;

    public MinutesVersion() {}

    public MinutesVersion(MeetingMinutes minutes, int number, LocalDateTime replacedAt) {
        this.minutes = minutes;
        this.number = number;
        this.topics = minutes.getTopics();
        this.decisions = minutes.getDecisions();
        this.notes = minutes.getNotes();
        this.submittedAt = minutes.getSubmittedAt();
        this.closedAt = minutes.getClosedAt();
        this.tieApproves = minutes.isTieApproves();
        this.replacedAt = replacedAt;
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public MeetingMinutes getMinutes() { return minutes; }

    public int getNumber() { return number; }

    public String getTopics() { return topics; }

    public String getDecisions() { return decisions; }

    public String getNotes() { return notes; }

    public LocalDateTime getSubmittedAt() { return submittedAt; }

    public LocalDateTime getClosedAt() { return closedAt; }

    public LocalDateTime getReplacedAt() { return replacedAt; }

    public boolean isTieApproves() { return tieApproves; }

    public int getApprovals() { return approvals; }
    public void setApprovals(int approvals) { this.approvals = approvals; }

    public int getRejections() { return rejections; }
    public void setRejections(int rejections) { this.rejections = rejections; }

    public int getPending() { return pending; }
    public void setPending(int pending) { this.pending = pending; }
}
