package com.breakground.destination;

/** 전광판용 여행지 정보와 현재 사용자의 이용 가능 여부. */
public record DestinationView(String slug, String name, String code, String sceneKey, DestinationType type,
                              Short diceFace, AccessLevel accessLevel, boolean accessible) {
    public static DestinationView of(Destination destination, boolean member) {
        return new DestinationView(destination.getSlug(), destination.getName(), destination.getAirportCode(),
                destination.getSceneKey(), destination.getType(), destination.getDiceFace(),
                destination.getAccessLevel(), destination.isAccessibleTo(member));
    }
}
