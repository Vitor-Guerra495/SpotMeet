package com.spotmeet.backend.repository;

import com.spotmeet.backend.model.MinutesVersion;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface MinutesVersionRepository extends JpaRepository<MinutesVersion, Long> {

    List<MinutesVersion> findByMinutesIdOrderByNumberAsc(Long minutesId);

    long countByMinutesId(Long minutesId);
}
