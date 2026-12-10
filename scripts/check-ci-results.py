"""Reject missing, failed, or skipped suites in required CI reports.

  check-ci-results.py live SPRING_DIR NODE_TAP V1_JSON LIVE_PRODUCTION_JSON LIVE_DEVELOPMENT_JSON
  check-ci-results.py mock NODE_TAP MOCK_JSON
"""
import glob
import json
import re
import sys
import xml.etree.ElementTree as ET

PROJECTS = ("desktop", "mobile")


def check_spring(spring_dir):
    results = [ET.parse(path).getroot() for path in glob.glob(f"{spring_dir}/TEST-*.xml")]
    required = {
        "ChatWebSocketRateLimitTest", "ChatReportIntegrationTest", "MessageRepositoryTest", "RateLimiterTest",
        "V2SchemaTest", "V2SecurityTest", "TravelApiTest", "BubbleApiTest", "AuthPropertiesTest", "HealthEndpointTest",
    }
    executed = {suite.attrib["name"].rsplit(".", 1)[-1] for suite in results if int(suite.attrib["tests"]) > 0}
    if not required <= executed or any(int(s.attrib[key]) for s in results for key in ("failures", "errors", "skipped")):
        sys.exit(f"Missing or unsuccessful Spring tests. Missing suites: {sorted(required - executed)}")
    return sum(int(s.attrib["tests"]) for s in results)


def check_node(tap_path, minimum, required_prefixes=()):
    with open(tap_path) as report:
        tap = report.read()
    summary = {name: int(count) for name, count in re.findall(r"^# (tests|pass|fail|skipped|cancelled|todo) (\d+)\s*$", tap, re.M)}
    if (
        summary.get("tests", 0) < minimum
        or summary.get("pass") != summary.get("tests")
        or any(summary.get(key, -1) != 0 for key in ("fail", "skipped", "cancelled", "todo"))
        or not all(re.search(rf"^ok [0-9]+ - {name}", tap, re.M) for name in required_prefixes)
    ):
        sys.exit(f"Missing or unsuccessful Node tests in {tap_path}: {summary}")
    return summary["pass"]


def browser_cases(suites):
    for suite in suites:
        for spec in suite.get("specs", []):
            for case in spec["tests"]:
                if case["status"] == "expected" and case["expectedStatus"] == "passed":
                    yield (spec["title"], case["projectName"])
        yield from browser_cases(suite.get("suites", []))


def check_browser(path, names):
    """Every named scenario passed on both projects, and nothing failed, flaked or was skipped."""
    with open(path) as report:
        browser = json.load(report)
    stats = browser["stats"]
    required = {(name, project) for name in names for project in PROJECTS}
    missing = required - set(browser_cases(browser["suites"]))
    if missing or any(stats[key] for key in ("unexpected", "flaky", "skipped")):
        sys.exit(f"Missing or unsuccessful browser tests in {path}: {stats}; missing {sorted(missing)}")
    return stats["expected"]


V1_BROWSER = (
    "café is usable before choosing chat or a game",
    "mail plane delivers a shot and returns to the game shelf",
    "mail plane finishes five deliveries and returns home",
    "mail plane warns before getting caught and can restart",
    "a failed report stays readable and preserves the reason for retry",
    "a chat room asks the age question before the anonymous user is created and links the policies",
)
LIVE_PRODUCTION_BROWSER = (
    "첫 접속에서 쿠키를 받고 전체 여행지 전광판에 잠금이 보이며 개발 로그인은 없다",
    "비회원 추첨은 꾸이년과 결항만 나오고 추첨마다 새 Idempotency-Key를 쓴다",
    "결항 여행도 새로고침하면 내 방으로 복구되고 공항으로 돌아가면 서버 세션이 끝난다",
    "주사위를 연달아 눌러도 추첨 요청은 하나다",
    "응답을 잃은 추첨은 같은 키로 다시 보내 같은 항공권을 받는다",
    "응답을 잃은 추첨의 여행지가 회원 전용으로 바뀌면 같은 키로 다시 받아도 입장하지 않는다",
    "세션 조회의 네트워크 오류와 5xx에서는 키를 지우지 않고 다시 시도하면 복구된다",
    "종료 요청이 실패해도 공항으로 돌아가고, 서버에 남은 세션은 다음 추첨이 대체한다",
    "여행 중 DESTINATION_FORBIDDEN이면 세션을 끝내고 공항에서 다시 출발하게 한다",
    "여행 중 DESTINATION_UNAVAILABLE이면 세션을 끝내고 공항에서 다시 출발하게 한다",
    "비회원은 회원 여행지의 비눗방울을 볼 수 없고 남의 세션은 없는 것으로 보인다",
    "비회원은 서버 비눗방울을 평문으로 보고 신고하며, 작성하려 하면 로그인을 안내한다",
)
LIVE_DEVELOPMENT_BROWSER = (
    "429 뒤 새로고침해도 같은 추첨 키를 재사용한다",
    "다른 탭 로그인 뒤에는 미완료 추첨 키를 재사용하지 않는다",
    "종료된 추첨 재응답은 항공권을 열지 않는다",
    "회원 여행 중 로그아웃하면 계정 조회가 실패해도 공항과 비회원 상태를 표시한다",
    "탈퇴 확인을 열어 둔 탭에서 다른 계정으로 바뀌면 삭제하지 않는다",
    "개발 로그인으로 가입해 닉네임을 정하고 회원 여행지와 비눗방울을 쓰고 로그아웃한다",
    "로그인이 풀린 회원 여행은 키를 지우지 않고 다시 로그인하면 이어진다",
    "회원 탈퇴는 최근 로그인이면 바로 끝나고 비회원으로 돌아간다",
    "꾸이년이 회원 전용으로 바뀐 뒤 그곳에서 로그아웃하면 장면을 닫고 전광판은 서버 카탈로그를 따른다",
    "로그아웃 중 시작한 추첨의 응답이 로그아웃 뒤에 와도 추첨 화면에 멈추지 않는다",
    "로그아웃 중 시작한 추첨의 항공권이 먼저 와도 로그아웃 뒤에는 닫힌다",
    "추첨 중 로그아웃하고 추첨 응답이 나중에 와도 공항으로 돌아온다",
    "탈퇴 중 시작한 추첨의 응답이 탈퇴 뒤에 와도 추첨 화면에 멈추지 않는다",
    "회원 추첨 응답이 늦는 사이 로그아웃해도 새 게스트 추첨이 되고, 늦은 응답은 화면과 잠금을 바꾸지 않는다",
    "회원 추첨 응답이 늦는 사이 탈퇴하면 늦은 응답은 무시되고 게스트로 다시 추첨할 수 있다",
    "게스트 여행 중 같은 탭에서 로그인했다가 로그아웃하면 게스트 여행이 이어진다",
)
MOCK_BROWSER = (
    "public travel reaches Quy Nhon and returns to the airport",
    "a cancelled flight reaches the room and returns to the airport",
    "the first roll asks the age question once and an under-14 answer does not roll",
    "login asks the age question first and links the terms and the privacy policy",
    "the airport describes the service and links the terms and the privacy policy",
    "shared links show a large preview image, a canonical URL and a travel icon",
)

mode, *paths = sys.argv[1:]
if mode == "live":
    spring_dir, tap_path, v1_path, production_path, development_path = paths
    spring = check_spring(spring_dir)
    node = check_node(tap_path, 6, ("live:", "live depth:"))
    chromium = (check_browser(v1_path, V1_BROWSER) + check_browser(production_path, LIVE_PRODUCTION_BROWSER)
                + check_browser(development_path, LIVE_DEVELOPMENT_BROWSER))
    print(f"Required live tests executed: Spring {spring}, Node {node}, Chromium {chromium}")
elif mode == "mock":
    tap_path, mock_path = paths
    node = check_node(tap_path, 6)
    chromium = check_browser(mock_path, MOCK_BROWSER)
    print(f"Required mock tests executed: Node {node}, Chromium {chromium}")
else:
    sys.exit(f"Unknown mode {mode!r}: use live or mock")
