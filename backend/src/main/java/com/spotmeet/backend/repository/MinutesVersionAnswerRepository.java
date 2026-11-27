package com.spotmeet.backend.repository;

import com.spotmeet.backend.model.MinutesVersionAnswer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface MinutesVersionAnswerRepository extends JpaRepository<MinutesVersionAnswer, Long> {

    List<MinutesVersionAnswer> findByVersionIdInOrderByRespondedAtAsc(Collection<Long> versionIds);
}
