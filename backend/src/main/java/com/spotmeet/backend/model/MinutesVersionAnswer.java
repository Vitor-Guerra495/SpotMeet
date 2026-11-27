package com.spotmeet.backend.model;

import jakarta.persistence.*;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import java.time.LocalDateTime;

/** Answer given to a rejected version of the minutes, copied from minutes_responses before the new round. */
@Entity
@Table(name = "minutes_version_answers")
public class MinutesVersionAnswer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "version_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private MinutesVersion version;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(nullable = false)
    private boolean approved;

    @Column(length = 300)
    private String reason;

    @Column(name = "responded_at", nullable = false)
    private LocalDateTime respondedAt;

    public MinutesVersionAnswer() {}

    public MinutesVersionAnswer(MinutesVersion version, MinutesResponse response) {
        this.version = version;
        this.user = response.getUser();
        this.approved = response.isApproved();
        this.reason = response.getReason();
        this.respondedAt = response.getRespondedAt();
    }

    public Long getId() { return id; }

    public MinutesVersion getVersion() { return version; }

    public User getUser() { return user; }

    public boolean isApproved() { return approved; }

    public String getReason() { return reason; }

    public LocalDateTime getRespondedAt() { return respondedAt; }
}
