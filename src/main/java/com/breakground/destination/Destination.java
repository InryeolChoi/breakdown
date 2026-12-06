package com.breakground.destination;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;

import java.time.Instant;

/** V2 여행지. 시드와 운영 SQL로만 바뀌므로 애플리케이션에서는 읽기만 한다. */
@Entity
@Table(name = "destination")
@Getter
public class Destination {
    @Id
    private Short id;

    @Column(name = "slug", length = 40, nullable = false, updatable = false)
    private String slug;

    @Column(name = "name", length = 60, nullable = false)
    private String name;

    @Column(name = "airport_code", length = 8, nullable = false)
    private String airportCode;

    @Column(name = "scene_key", length = 40, nullable = false)
    private String sceneKey;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", length = 16, nullable = false)
    private DestinationType type;

    @Enumerated(EnumType.STRING)
    @Column(name = "access_level", length = 16, nullable = false)
    private AccessLevel accessLevel;

    @Column(name = "dice_face")
    private Short diceFace;

    @Column(name = "active", nullable = false)
    private boolean active;

    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    protected Destination() {}

    public boolean isStayHome() {
        return type == DestinationType.STAY_HOME;
    }

    /** 현재 사용자가 이 여행지를 이용할 수 있는지. 비활성 여행지는 아무도 이용할 수 없다. */
    public boolean isAccessibleTo(boolean member) {
        return active && (accessLevel == AccessLevel.PUBLIC || member);
    }
}
