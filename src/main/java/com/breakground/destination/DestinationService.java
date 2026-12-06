package com.breakground.destination;

import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.List;

@Service
@Transactional(readOnly = true)
public class DestinationService {
    /** 주사위 면 순서, 결항 공간은 마지막. */
    static final Comparator<Destination> BOARD_ORDER = Comparator
            .comparing((Destination d) -> d.getDiceFace() == null ? Short.MAX_VALUE : d.getDiceFace())
            .thenComparing(Destination::getSlug);
    private final DestinationRepository destinations;

    public DestinationService(DestinationRepository destinations) {
        this.destinations = destinations;
    }

    public List<Destination> activeCatalog() {
        return destinations.findByActiveTrue().stream().sorted(BOARD_ORDER).toList();
    }

    public Destination requireActive(String slug) {
        return destinations.findBySlugAndActiveTrue(slug)
                .orElseThrow(() -> new ApiException(ErrorCode.DESTINATION_NOT_FOUND));
    }

    /** 활성이고 현재 사용자가 이용할 수 있는 여행지. 권한이 없으면 403이다. */
    public Destination requireAccessible(String slug, boolean member) {
        Destination destination = requireActive(slug);
        if (!destination.isAccessibleTo(member)) {
            throw new ApiException(ErrorCode.DESTINATION_FORBIDDEN);
        }
        return destination;
    }
}
