package com.spotmeet.backend.repository;

import com.spotmeet.backend.model.Meeting;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface MeetingRepository extends JpaRepository<Meeting, Long> {

    List<Meeting> findByCommitteeIdOrderByStartsAtDesc(Long committeeId);

    List<Meeting> findBySeriesIdOrderByStartsAtAsc(Long seriesId);

    boolean existsByAttachmentId(Long fileId);

    /** A meeting of the committee with the same title (ignoring case), start and end that was not canceled. */
    boolean existsByCommitteeIdAndTitleIgnoreCaseAndStartsAtAndEndsAtAndCanceledAtIsNull(
            Long committeeId, String title, LocalDateTime startsAt, LocalDateTime endsAt);
}
