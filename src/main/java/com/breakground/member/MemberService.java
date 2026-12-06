package com.breakground.member;

import com.breakground.anonymoususer.KoreanNicknameGenerator;
import com.breakground.bubble.BubbleReportRepository;
import com.breakground.bubble.BubbleRepository;
import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import com.breakground.common.api.TextRules;
import com.breakground.travel.TravelSessionRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Service
public class MemberService {
    public static final int MAX_NICKNAME_LENGTH = 20;
    private final MemberRepository members;
    private final TravelSessionRepository sessions;
    private final BubbleRepository bubbles;
    private final BubbleReportRepository reports;
    private final KoreanNicknameGenerator nicknames;
    private final Clock clock;
    private final TransactionTemplate transaction;

    public MemberService(MemberRepository members, TravelSessionRepository sessions, BubbleRepository bubbles,
                         BubbleReportRepository reports, KoreanNicknameGenerator nicknames, Clock clock,
                         PlatformTransactionManager transactionManager) {
        this.members = members;
        this.sessions = sessions;
        this.bubbles = bubbles;
        this.reports = reports;
        this.nicknames = nicknames;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    public record LoginResult(Member member, boolean newMember) {}

    /** 제공자 계정으로 회원을 찾거나 만든다. 첫 로그인이 동시에 두 번 와도 행은 하나다. */
    public LoginResult login(AuthProvider provider, String subject) {
        if (subject == null || subject.isBlank() || subject.length() > 255) {
            throw new IllegalArgumentException("제공자 계정 식별자가 올바르지 않습니다.");
        }
        try {
            return transaction.execute(status -> loginOnce(provider, subject));
        } catch (DataIntegrityViolationException raced) {
            // 실패한 트랜잭션은 이미 끝났으므로 새 트랜잭션에서 승자 행을 읽는다.
            return transaction.execute(status -> loginOnce(provider, subject));
        }
    }

    private LoginResult loginOnce(AuthProvider provider, String subject) {
        Instant now = now();
        return members.findByProviderAndProviderSubject(provider, subject)
                .map(member -> {
                    member.recordLogin(now);
                    return new LoginResult(member, false);
                })
                .orElseGet(() -> new LoginResult(
                        members.saveAndFlush(new Member(provider, subject, nicknames.generate(), now)), true));
    }

    @Transactional
    public Member changeNickname(long memberId, String raw) {
        String nickname = TextRules.clean(raw, MAX_NICKNAME_LENGTH, false);
        if (nickname == null) {
            throw new ApiException(ErrorCode.INVALID_NICKNAME);
        }
        Member member = members.findById(memberId).orElseThrow(() -> new ApiException(ErrorCode.AUTHENTICATION_REQUIRED));
        member.changeNickname(nickname);
        return member;
    }

    /**
     * 회원 탈퇴. 회원이 남긴 비눗방울, 회원 소유 여행, 회원이 접수한 신고와 회원 행을 함께 지운다.
     * 다른 사람이 이 회원의 비눗방울을 신고하며 복사한 증거는 작성자 연결만 끊고(FK SET NULL) 보존 기한까지 남는다.
     */
    @Transactional
    public void withdraw(long memberId) {
        bubbles.deleteByMember(memberId);
        sessions.deleteByMember(memberId);
        reports.deleteFiledBy(memberId);
        members.deleteById(memberId);
        members.flush();
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
