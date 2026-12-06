package com.breakground.destination;

import com.breakground.auth.Viewer;
import com.breakground.auth.ViewerResolver;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/destinations")
public class DestinationController {
    private final DestinationService destinations;
    private final ViewerResolver viewers;

    public DestinationController(DestinationService destinations, ViewerResolver viewers) {
        this.destinations = destinations;
        this.viewers = viewers;
    }

    public record CatalogResponse(List<DestinationView> items) {}

    /** 비회원에게도 모든 활성 여행지를 보여 주고 accessible로 이용 가능 여부를 구분한다. */
    @GetMapping
    public CatalogResponse catalog(HttpServletRequest request) {
        boolean member = viewers.resolve(request).isMember();
        return new CatalogResponse(destinations.activeCatalog().stream()
                .map(destination -> DestinationView.of(destination, member)).toList());
    }

    @GetMapping("/{slug}")
    public DestinationView destination(@PathVariable String slug, HttpServletRequest request) {
        Viewer viewer = viewers.resolve(request);
        return DestinationView.of(destinations.requireActive(slug), viewer.isMember());
    }
}
