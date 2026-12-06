package com.breakground.bubble;

import com.breakground.auth.GuestIdentity;
import com.breakground.auth.Viewer;
import com.breakground.auth.ViewerResolver;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class BubbleController {
    private final BubbleService bubbles;
    private final ViewerResolver viewers;
    private final GuestIdentity guests;

    public BubbleController(BubbleService bubbles, ViewerResolver viewers, GuestIdentity guests) {
        this.bubbles = bubbles;
        this.viewers = viewers;
        this.guests = guests;
    }

    public record BubbleList(List<BubbleView> items) {}

    public record BubbleRequest(String content) {}

    public record ReportRequest(String reason) {}

    public record ReportResponse(String reportId) {}

    @GetMapping("/destinations/{slug}/bubbles")
    public BubbleList list(@PathVariable String slug, @RequestParam(required = false) Integer limit,
                           HttpServletRequest request) {
        return new BubbleList(bubbles.list(slug, viewers.resolve(request), limit));
    }

    @PostMapping("/destinations/{slug}/bubbles")
    @ResponseStatus(HttpStatus.CREATED)
    public BubbleView post(@PathVariable String slug, @RequestBody BubbleRequest body, HttpServletRequest request) {
        return bubbles.post(slug, viewers.resolve(request), body.content());
    }

    @PostMapping("/bubbles/{id}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    public ReportResponse report(@PathVariable String id, @RequestBody ReportRequest body,
                                 HttpServletRequest request, HttpServletResponse response) {
        Viewer viewer = viewers.resolve(request);
        if (!viewer.isMember()) {
            viewer = viewer.withGuestHash(guests.ensure(request, response));
        }
        BubbleReport report = bubbles.report(id, viewer, request.getRemoteAddr(), body.reason());
        return new ReportResponse(report.getId().toString());
    }
}
