package com.breakground.bubble;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BubbleRepository extends JpaRepository<Bubble, UUID> {
    @Query("""
            select b from Bubble b
            where b.destination.id = :destinationId and b.status = com.breakground.bubble.BubbleStatus.VISIBLE
              and b.expiresAt > :now
            order by b.createdAt desc, b.id desc
            """)
    List<Bubble> findVisible(@Param("destinationId") Short destinationId, @Param("now") Instant now, Limit limit);

    /** 신고 접수와 숨김이 경합하지 않도록 원본 행을 잠근다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from Bubble b join fetch b.destination where b.id = :id")
    Optional<Bubble> findForUpdate(@Param("id") UUID id);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from Bubble b where b.expiresAt <= :now")
    int deleteExpired(@Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from Bubble b where b.memberId = :memberId")
    int deleteByMember(@Param("memberId") Long memberId);
}
