package com.spotmeet.backend.repository;

import com.spotmeet.backend.model.PollVote;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface PollVoteRepository extends JpaRepository<PollVote, Long> {

    List<PollVote> findByPollIdInOrderByVotedAtAsc(Collection<Long> pollIds);

    Optional<PollVote> findByPollIdAndUserId(Long pollId, Long userId);
}
