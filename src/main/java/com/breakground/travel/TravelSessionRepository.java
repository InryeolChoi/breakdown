package com.breakground.travel;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TravelSessionRepository extends JpaRepository<TravelSession, UUID> {
    Optional<TravelSession> findByMemberIdAndIdempotencyKey(Long memberId, UUID idempotencyKey);

    Optional<TravelSession> findByGuestHashAndIdempotencyKey(String guestHash, UUID idempotencyKey);

    List<TravelSession> findByMemberIdAndEndedAtIsNull(Long memberId);

    List<TravelSession> findByGuestHashAndEndedAtIsNull(String guestHash);

    /** 최대 진행 시간을 넘긴 미종료 세션을 한 번에 만료 처리한다. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update TravelSession s set s.endedAt = :now, s.endReason = com.breakground.travel.EndReason.EXPIRED
            where s.endedAt is null and s.startedAt <= :startedBefore
            """)
    int expireStartedBefore(@Param("startedBefore") Instant startedBefore, @Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from TravelSession s where s.startedAt < :startedBefore")
    int deleteStartedBefore(@Param("startedBefore") Instant startedBefore);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from TravelSession s where s.memberId = :memberId")
    int deleteByMember(@Param("memberId") Long memberId);
}
