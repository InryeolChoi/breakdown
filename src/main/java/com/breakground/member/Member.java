package com.breakground.member;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;

import java.time.Instant;

/** 소셜 로그인 회원. 제공자의 계정 식별자만 저장하고 이메일·이름은 받지 않는다. */
@Entity
@Table(name = "member")
@Getter
public class Member {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(name = "provider", length = 16, nullable = false, updatable = false)
    private AuthProvider provider;

    @Column(name = "provider_subject", length = 255, nullable = false, updatable = false)
    private String providerSubject;

    @Column(name = "nickname", length = 20, nullable = false)
    private String nickname;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "last_login_at", nullable = false)
    private Instant lastLoginAt;

    protected Member() {}

    public Member(AuthProvider provider, String providerSubject, String nickname, Instant now) {
        this.provider = provider;
        this.providerSubject = providerSubject;
        this.nickname = nickname;
        this.createdAt = now;
        this.lastLoginAt = now;
    }

    public void recordLogin(Instant now) {
        lastLoginAt = now;
    }

    public void changeNickname(String nickname) {
        this.nickname = nickname;
    }
}
