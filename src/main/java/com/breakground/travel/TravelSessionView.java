package com.breakground.travel;

import com.breakground.destination.Destination;

import java.time.Instant;
import java.util.UUID;

public record TravelSessionView(UUID sessionId, TravelOutcome outcome, Short diceFace, Place destination,
                                Instant startedAt, Instant endedAt) {
    public record Place(String slug, String name, String code, String sceneKey) {
        static Place of(Destination destination) {
            return new Place(destination.getSlug(), destination.getName(), destination.getAirportCode(),
                    destination.getSceneKey());
        }
    }

    public static TravelSessionView of(TravelSession session) {
        return new TravelSessionView(session.getId(), session.getOutcome(), session.getDiceFace(),
                Place.of(session.getDestination()), session.getStartedAt(), session.getEndedAt());
    }
}
