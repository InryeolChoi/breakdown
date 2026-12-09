package com.breakground.travel;

import com.breakground.auth.GuestIdentity;
import com.breakground.auth.Viewer;
import com.breakground.auth.ViewerResolver;
import com.breakground.common.api.ApiException;
import com.breakground.common.api.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/travel")
public class TravelController {
    private final TravelService travel;
    private final ViewerResolver viewers;
    private final GuestIdentity guests;

    public TravelController(TravelService travel, ViewerResolver viewers, GuestIdentity guests) {
        this.travel = travel;
        this.viewers = viewers;
        this.guests = guests;
    }

    /** 본문은 받지 않는다. 클라이언트가 보낸 어떤 값도 결과나 권한에 쓰지 않는다. */
    @PostMapping("/roll")
    public ResponseEntity<TravelSessionView> roll(
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @RequestHeader(value = "X-Roll-Subject", required = false) String rollSubject,
            HttpServletRequest request, HttpServletResponse response) {
        UUID key = parseKey(idempotencyKey);
        Viewer viewer = viewers.resolve(request);
        viewer = viewer.withGuestHash(guests.ensure(request, response));
        if (rollSubject != null && !viewer.rollSubject().equals(rollSubject)) {
            throw new ApiException(ErrorCode.ROLL_SUBJECT_CHANGED);
        }
        TravelService.RollResult result = travel.roll(viewer, key, request.getRemoteAddr());
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(TravelSessionView.of(result.session()));
    }

    @GetMapping("/sessions/{id}")
    public TravelSessionView session(@PathVariable String id, HttpServletRequest request) {
        return TravelSessionView.of(travel.resume(viewers.resolve(request), id));
    }

    @PostMapping("/sessions/{id}/end")
    public TravelSessionView end(@PathVariable String id, HttpServletRequest request) {
        return TravelSessionView.of(travel.end(viewers.resolve(request), id));
    }

    private static UUID parseKey(String raw) {
        if (raw == null || raw.length() != 36) {
            throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REQUIRED);
        }
        try {
            return UUID.fromString(raw);
        } catch (IllegalArgumentException e) {
            throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REQUIRED);
        }
    }
}
