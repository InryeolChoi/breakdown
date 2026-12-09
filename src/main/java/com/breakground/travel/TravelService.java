package com.breakground.travel;

import com.breakground.auth.Viewer;
import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import com.breakground.common.api.V2RateLimit;
import com.breakground.destination.Destination;
import com.breakground.destination.DestinationService;
import com.breakground.destination.DestinationType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class TravelService {
    private final TravelSessionRepository sessions;
    private final DestinationService destinations;
    private final TravelRandom random;
    private final TravelProperties properties;
    private final V2RateLimit rateLimit;
    private final Clock clock;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;

    public TravelService(TravelSessionRepository sessions, DestinationService destinations, TravelRandom random,
                         TravelProperties properties, V2RateLimit rateLimit, Clock clock,
                         JdbcTemplate jdbc, PlatformTransactionManager transactionManager) {
        this.sessions = sessions;
        this.destinations = destinations;
        this.random = random;
        this.properties = properties;
        this.rateLimit = rateLimit;
        this.clock = clock;
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    public record RollResult(TravelSession session, boolean created) {}

    /**
     * 서버가 결과를 정한다. 같은 주체·같은 키의 재전송(동시 요청 포함)은 새 행 없이 처음 결과를 돌려준다.
     * 새 결과를 만들면 같은 주체의 다른 진행 세션은 REPLACED로 끝난다.
     */
    public RollResult roll(Viewer viewer, UUID idempotencyKey, String clientIp) {
        TravelOwner owner = viewer.actingOwner();
        if (!viewer.isMember()) {
            rateLimit.acquire("v2-roll-ip", clientIp, properties.guestRollIpLimit());
        }
        rateLimit.acquire("v2-roll", ownerKey(owner), properties.rollLimit());
        return transaction.execute(status -> {
            // PostgreSQL releases this owner lock at commit or rollback, even across app instances.
            jdbc.queryForList("select pg_advisory_xact_lock(hashtextextended(?, 0))", "travel:" + ownerKey(owner));
            Optional<TravelSession> replay = findByKey(owner, idempotencyKey);
            if (replay.isPresent()) {
                return new RollResult(replay.get(), false);
            }

            Destination destination = draw(viewer.isMember());
            Instant startedAt = now();
            if (owner.memberId() != null) {
                sessions.replaceOpenMemberSessions(owner.memberId(), startedAt);
            } else {
                sessions.replaceOpenGuestSessions(owner.guestHash(), startedAt);
            }
            TravelSession created = sessions.saveAndFlush(new TravelSession(owner, destination, idempotencyKey, startedAt, viewer.guestHash()));
            return new RollResult(created, true);
        });
    }

    /** 결항을 먼저 뽑고, 아니면 현재 사용자가 이용할 수 있는 활성 정상 여행지에서 균등하게 고른다. */
    Destination draw(boolean member) {
        List<Destination> catalog = destinations.activeCatalog();
        List<Destination> eligible = catalog.stream()
                .filter(d -> d.getType() == DestinationType.TRAVEL && d.isAccessibleTo(member)).toList();
        if (eligible.isEmpty()) {
            throw new ApiException(ErrorCode.NO_DESTINATION_AVAILABLE);
        }
        Optional<Destination> stayHome = catalog.stream().filter(Destination::isStayHome).findFirst();
        if (stayHome.isPresent() && random.nextInt(properties.cancellationOneIn()) == 0) {
            return stayHome.get();
        }
        return eligible.get(random.nextInt(eligible.size()));
    }

    /** 복구용 조회. 진행 중이고 지금도 이용할 수 있는 세션만 200이다. */
    @Transactional(noRollbackFor = ApiException.class)
    public TravelSession resume(Viewer viewer, String rawId) {
        TravelSession session = requireOwned(viewer, rawId);
        expireIfOverdue(session);
        if (session.isEnded()) {
            throw new ApiException(ErrorCode.SESSION_ENDED);
        }
        Destination destination = session.getDestination();
        if (!destination.isActive()) {
            throw new ApiException(ErrorCode.DESTINATION_UNAVAILABLE);
        }
        if (!destination.isAccessibleTo(viewer.isMember())) {
            throw new ApiException(ErrorCode.DESTINATION_FORBIDDEN);
        }
        return session;
    }

    /** 반복 호출해도 처음 종료 기록을 유지한다. 여행지가 비활성·권한 회수되어도 종료할 수 있다. */
    @Transactional
    public TravelSession end(Viewer viewer, String rawId) {
        TravelSession session = requireOwned(viewer, rawId);
        expireIfOverdue(session);
        session.end(now(), EndReason.USER);
        return session;
    }

    private void expireIfOverdue(TravelSession session) {
        if (!session.isEnded() && !session.getStartedAt().plus(properties.sessionMaxDuration()).isAfter(now())) {
            session.end(now(), EndReason.EXPIRED);
        }
    }

    /**
     * 소유자만 볼 수 있다. 다른 사람의 세션은 존재 여부를 숨긴다(404).
     * 로그아웃한 발권 브라우저에만 401을 돌려줘 재로그인 뒤 복구할 수 있게 한다.
     */
    private TravelSession requireOwned(Viewer viewer, String rawId) {
        UUID id;
        try {
            id = UUID.fromString(rawId);
        } catch (IllegalArgumentException e) {
            throw new ApiException(ErrorCode.SESSION_NOT_FOUND);
        }
        TravelSession session = sessions.findForUpdate(id).orElseThrow(() -> new ApiException(ErrorCode.SESSION_NOT_FOUND));
        if (session.getMemberId() != null) {
            if (!viewer.isMember()) {
                if (viewer.guestHash() != null && viewer.guestHash().equals(session.getMemberBrowserHash())) {
                    throw new ApiException(ErrorCode.AUTHENTICATION_REQUIRED);
                }
                throw new ApiException(ErrorCode.SESSION_NOT_FOUND);
            }
            if (!session.getMemberId().equals(viewer.memberId())) {
                throw new ApiException(ErrorCode.SESSION_NOT_FOUND);
            }
        } else if (viewer.guestHash() == null || !session.getGuestHash().equals(viewer.guestHash())) {
            throw new ApiException(ErrorCode.SESSION_NOT_FOUND);
        }
        return session;
    }

    private Optional<TravelSession> findByKey(TravelOwner owner, UUID key) {
        return owner.memberId() != null
                ? sessions.findByMemberIdAndIdempotencyKey(owner.memberId(), key)
                : sessions.findByGuestHashAndIdempotencyKey(owner.guestHash(), key);
    }

    private static String ownerKey(TravelOwner owner) {
        return owner.memberId() != null ? "m" + owner.memberId() : "g" + owner.guestHash();
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
