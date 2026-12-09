import {execFileSync} from 'node:child_process';
import {expect, test, type APIRequestContext, type Page, type Request} from '@playwright/test';

// Browser scenarios against the real V2 Spring API and PostgreSQL (no mock).
//   LIVE_V2=production  a production build (`NEXT_PUBLIC_TRAVEL_API` unset → http): guest flows, failures
//   LIVE_V2=development a development server built with NEXT_PUBLIC_TRAVEL_API=http NEXT_PUBLIC_DEV_LOGIN=true:
//                       member flows through the backend's development login
// The backend must run with BREAKDOZE_DEV_LOGIN_ENABLED=true. A cancellation chance of 1/2
// (`--breakdoze.travel.cancellation-one-in=2`) keeps the "roll until" loops short.
const live = process.env.LIVE_V2;
test.skip(!live, 'LIVE_V2 not set: needs the V2 Spring backend');
test.use({actionTimeout: 15_000});
test.setTimeout(150_000);

const tripKey = 'breakdoze-current-trip';

/**
 * Changes the catalog in the throwaway integration database (LIVE_V2_DB), never a shared one.
 * Runs psql in the local Docker container, or directly with the PG* environment when
 * LIVE_V2_PG_CONTAINER is empty (CI's PostgreSQL service).
 */
function catalogSql(sql: string) {
  const database = process.env.LIVE_V2_DB;
  if (!database || !/_it$/.test(database)) throw new Error('LIVE_V2_DB must name the *_it integration database');
  const container = process.env.LIVE_V2_PG_CONTAINER ?? 'breakground-postgres';
  const psql = ['psql', '-X', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql];
  if (container) execFileSync('docker', ['exec', container, 'psql', '-U', 'breakground', ...psql.slice(1)]);
  else execFileSync(psql[0], psql.slice(1));
}
const airportScene = '[data-scene="airport"][data-rendered]';

/**
 * Fails the account check (GET /api/auth/me) only when `answer` is called. What the page shows before
 * then cannot depend on that answer, however long a slow runner takes to switch the 3D scene (hosted
 * CI froze the page about 5 s there), so callers wait with the scene budget. The client gives up on a
 * request after 10 s; `gaveUp` tells whether it did, which a screen waiting for the check would need.
 */
async function failAccountCheckLater(page: Page) {
  let answer!: () => void;
  const answered = new Promise<void>(resolve => { answer = resolve; });
  let gaveUp = false;
  page.on('requestfailed', request => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/auth/me') gaveUp = true;
  });
  await page.route('**/api/auth/me', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await answered;
    await route.fulfill({status: 503, json: {code: 'INTERNAL_ERROR'}}).catch(() => undefined);
  });
  return {answer, gaveUp: () => gaveUp};
}

async function openAirport(page: Page) {
  await page.goto('/');
  await expect(page.locator(airportScene)).toBeVisible({timeout: 45_000});
  await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 30_000});
}

/** Rolls until the ticket is the wanted kind; other tickets are closed, which ends their session. */
async function rollUntil(page: Page, wanted: 'travel' | 'cancelled') {
  for (let attempt = 0; attempt < 24; attempt++) {
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({timeout: 20_000});
    const cancelled = (await dialog.getAttribute('aria-label')) === '항공편 결항';
    if (cancelled === (wanted === 'cancelled')) return dialog;
    await dialog.getByRole('button', {name: '닫기'}).click();
    await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 20_000});
  }
  throw new Error(`no ${wanted} ticket in 24 rolls`);
}

async function depart(page: Page, cancelled: boolean) {
  await page.getByRole('button', {name: cancelled ? '내 방으로' : '출발하기'}).click();
  const skip = page.getByRole('button', {name: '연출 건너뛰기'});
  if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => undefined);
  const scene = page.locator('[data-scene][data-rendered]:not([data-scene="airport"])');
  await expect(scene).toBeVisible({timeout: 45_000});
  return (await scene.getAttribute('data-scene'))!;
}

async function departForMemberDestination(page: Page) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const ticket = await rollUntil(page, 'travel');
    if (!(await ticket.textContent())?.includes('꾸이년')) {
      expect(await depart(page, false)).not.toBe('quy-nhon');
      return;
    }
    await ticket.getByRole('button', {name: '닫기'}).click();
  }
  throw new Error('no member-only destination in 24 normal rolls');
}

async function departForQuyNhon(page: Page) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const ticket = await rollUntil(page, 'travel');
    if ((await ticket.textContent())?.includes('꾸이년')) {
      expect(await depart(page, false)).toBe('quy-nhon');
      return;
    }
    await ticket.getByRole('button', {name: '닫기'}).click();
    await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 20_000});
  }
  throw new Error('no Quy Nhon ticket in 60 normal rolls');
}

/** Holds matching requests until `release()`; `arrived` resolves when the first one is held. */
async function holdRequests(page: Page, url: string, method: string) {
  let release!: () => void;
  let seen!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  const arrived = new Promise<void>(resolve => { seen = resolve; });
  await page.route(url, async route => {
    if (route.request().method() !== method) { await route.fallback(); return; }
    seen();
    await released;
    await route.continue().catch(() => undefined);
  });
  return {arrived, release};
}

const storedTrip = (page: Page) => page.evaluate(key => sessionStorage.getItem(key), tripKey);

async function sessionStatus(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/travel/sessions/${id}`);
  return {status: response.status(), body: await response.json()};
}

/** A member in a separate cookie jar, made through the backend's development login. */
async function memberRequest(playwright: {request: {newContext(options: {baseURL: string}): Promise<APIRequestContext>}}, baseURL: string, subject: string) {
  const request = await playwright.request.newContext({baseURL});
  await request.get('/api/auth/me');
  const token = (await request.storageState()).cookies.find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
  const login = await request.post('/api/auth/dev-login', {data: {subject}, headers: {'X-XSRF-TOKEN': token}});
  expect(login.status()).toBe(200);
  const fresh = (await request.storageState()).cookies.find(cookie => cookie.name === 'XSRF-TOKEN')?.value ?? token;
  return {request, token: fresh};
}

test.describe('production build, guest', () => {
  test.skip(live !== 'production', 'production build scenarios');

  test('첫 접속에서 쿠키를 받고 전체 여행지 전광판에 잠금이 보이며 개발 로그인은 없다', async ({page, context}) => {
    const calls: string[] = [];
    page.on('request', request => { if (request.url().includes('/api/')) calls.push(`${request.method()} ${new URL(request.url()).pathname}`); });
    await openAirport(page);
    expect(calls[0]).toBe('GET /api/auth/me');
    const names = (await context.cookies()).map(cookie => cookie.name);
    expect(names).toEqual(expect.arrayContaining(['breakdoze_guest', 'XSRF-TOKEN']));
    const rows = page.locator('.airport-board li');
    await expect(rows).toHaveCount(6);
    await expect(page.locator('.airport-board li[data-ready="true"]')).toHaveCount(1);
    await expect(page.locator('.airport-board li[data-ready="true"]')).toContainText('베트남 꾸이년 해변');
    await expect(page.locator('.airport-board li[data-ready="false"]').first()).toContainText('회원 전용');
    await expect(page.getByRole('button', {name: '회원가입', exact: true})).toHaveCount(0);
    await page.getByRole('button', {name: '로그인', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: '로그인'});
    await expect(dialog).toContainText('지금은 로그인할 수 없어요');
    await expect(dialog.getByLabel('개발용 로그인 ID')).toHaveCount(0);
    expect(calls.some(call => call.includes('dev-login'))).toBe(false);
  });

  test('비회원 추첨은 꾸이년과 결항만 나오고 추첨마다 새 Idempotency-Key를 쓴다', async ({page}) => {
    const keys: string[] = [];
    page.on('request', request => { if (request.url().endsWith('/api/travel/roll')) keys.push(request.headers()['idempotency-key']); });
    await openAirport(page);
    const cancelled = await rollUntil(page, 'cancelled');
    await expect(cancelled).toContainText('오늘의 항공편은 결항되었습니다.');
    await cancelled.getByRole('button', {name: '닫기'}).click();
    const ticket = await rollUntil(page, 'travel');
    await expect(ticket).toContainText('주사위 2 · UIH');
    await expect(ticket).toContainText('베트남 꾸이년 해변');
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('결항 여행도 새로고침하면 내 방으로 복구되고 공항으로 돌아가면 서버 세션이 끝난다', async ({page}) => {
    await openAirport(page);
    await rollUntil(page, 'cancelled');
    expect(await depart(page, true)).toBe('stay-home');
    const id = (await storedTrip(page))!;
    await page.reload();
    await expect(page.locator('[data-scene="stay-home"][data-rendered]')).toBeVisible({timeout: 45_000});
    await page.getByRole('button', {name: '↶ 공항으로 돌아가기'}).click();
    await expect(page.locator(airportScene)).toBeVisible({timeout: 30_000});
    expect(await storedTrip(page)).toBeNull();
    expect((await sessionStatus(page.request, id)).body.code).toBe('SESSION_ENDED');
  });

  test('주사위를 연달아 눌러도 추첨 요청은 하나다', async ({page}) => {
    let rolls = 0;
    page.on('request', request => { if (request.url().endsWith('/api/travel/roll')) rolls++; });
    await openAirport(page);
    const button = page.getByRole('button', {name: '주사위 던지기'});
    await button.evaluate(element => { for (let i = 0; i < 5; i++) (element as HTMLButtonElement).click(); });
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 20_000});
    expect(rolls).toBe(1);
  });

  test('응답을 잃은 추첨은 같은 키로 다시 보내 같은 항공권을 받는다', async ({page}) => {
    await openAirport(page);
    const seen: {key: string; status?: number; sessionId?: string}[] = [];
    let drop = true;
    await page.route('**/api/travel/roll', async route => {
      const key = route.request().headers()['idempotency-key'];
      const response = await route.fetch();
      const body = await response.json();
      seen.push({key, status: response.status(), sessionId: body.sessionId});
      if (drop) { drop = false; await route.abort('failed'); }
      else await route.fulfill({response});
    });
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    const notice = page.locator('.travel-notice.error');
    await expect(notice).toContainText('같은 추첨을 이어서');
    await notice.getByRole('button', {name: '다시 던지기'}).click();
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 20_000});
    expect(seen).toHaveLength(2);
    expect(seen[1].key).toBe(seen[0].key);
    expect(seen[0].status).toBe(201);
    expect(seen[1].status).toBe(200);
    expect(seen[1].sessionId).toBe(seen[0].sessionId);
    await expect(page.locator('.ticket-stub span')).toHaveText(seen[0].sessionId!.slice(0, 8).toUpperCase());
  });

  test('세션 조회의 네트워크 오류와 5xx에서는 키를 지우지 않고 다시 시도하면 복구된다', async ({page}) => {
    await openAirport(page);
    await rollUntil(page, 'travel');
    expect(await depart(page, false)).toBe('quy-nhon');
    const id = (await storedTrip(page))!;
    for (const fail of ['abort', 500, 502] as const) {
      await page.route('**/api/travel/sessions/*', route => fail === 'abort' ? route.abort('failed') :
        route.fulfill({status: fail, contentType: 'application/json',
          body: JSON.stringify(fail === 500 ? {code: 'INTERNAL_ERROR', message: '잠시 문제가 생겼어요.'} : {message: 'Bad gateway'})}));
      await page.reload();
      const notice = page.locator('.travel-notice.error');
      await expect(notice).toContainText('연결이 불안정해요', {timeout: 30_000});
      expect(await storedTrip(page)).toBe(id);
      await page.unroute('**/api/travel/sessions/*');
      await notice.getByRole('button', {name: '다시 시도'}).click();
      await expect(page.locator('[data-scene="quy-nhon"][data-rendered]')).toBeVisible({timeout: 45_000});
    }
  });

  test('종료 요청이 실패해도 공항으로 돌아가고, 서버에 남은 세션은 다음 추첨이 대체한다', async ({page}) => {
    await openAirport(page);
    await rollUntil(page, 'travel');
    await depart(page, false);
    const id = (await storedTrip(page))!;
    await page.route('**/api/travel/sessions/*/end', route => route.fulfill({status: 500, contentType: 'application/json',
      body: JSON.stringify({code: 'INTERNAL_ERROR', message: '잠시 문제가 생겼어요.'})}));
    await page.getByRole('button', {name: '‹ 공항으로 돌아가기'}).click();
    await expect(page.locator(airportScene)).toBeVisible({timeout: 30_000});
    expect(await storedTrip(page)).toBeNull();
    await page.unroute('**/api/travel/sessions/*/end');
    expect((await sessionStatus(page.request, id)).status).toBe(200);
    await page.reload();
    await expect(page.locator(airportScene)).toBeVisible({timeout: 45_000});
    await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 30_000});
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 20_000});
    expect((await sessionStatus(page.request, id)).body.code).toBe('SESSION_ENDED');
  });

  for (const change of [
    {code: 'DESTINATION_FORBIDDEN', apply: "UPDATE destination SET access_level = 'MEMBER' WHERE slug = 'quy-nhon'",
      undo: "UPDATE destination SET access_level = 'PUBLIC' WHERE slug = 'quy-nhon'"},
    {code: 'DESTINATION_UNAVAILABLE', apply: "UPDATE destination SET active = false WHERE slug = 'quy-nhon'",
      undo: "UPDATE destination SET active = true WHERE slug = 'quy-nhon'"},
  ]) {
    test(`여행 중 ${change.code}이면 세션을 끝내고 공항에서 다시 출발하게 한다`, async ({page}) => {
      await openAirport(page);
      await rollUntil(page, 'travel');
      await depart(page, false);
      const id = (await storedTrip(page))!;
      const ends: string[] = [];
      page.on('request', request => { if (request.url().endsWith('/end')) ends.push(request.url()); });
      catalogSql(change.apply);
      try {
        expect((await sessionStatus(page.request, id)).body.code).toBe(change.code);
        await page.reload();
        await expect(page.locator('.travel-notice.error')).toContainText('공항에서 다시 출발해 주세요.', {timeout: 30_000});
        await expect(page.locator(airportScene)).toBeVisible({timeout: 45_000});
        expect(await storedTrip(page)).toBeNull();
        expect(ends).toHaveLength(1);
        expect((await sessionStatus(page.request, id)).body.code).toBe('SESSION_ENDED');
      } finally {
        catalogSql(change.undo);
      }
    });
  }

  test('응답을 잃은 추첨의 여행지가 회원 전용으로 바뀌면 같은 키로 다시 받아도 입장하지 않는다', async ({page}) => {
    await openAirport(page);
    const seen: {key: string; status: number; outcome: string}[] = [];
    let dropTravel = true;
    await page.route('**/api/travel/roll', async route => {
      const key = route.request().headers()['idempotency-key'];
      const response = await route.fetch();
      const body = await response.json();
      seen.push({key, status: response.status(), outcome: body.outcome});
      // The server has issued a normal ticket; the browser never hears about it.
      if (dropTravel && body.outcome === 'TRAVEL') { dropTravel = false; await route.abort('failed'); }
      else await route.fulfill({response});
    });
    const roll = page.getByRole('button', {name: '주사위 던지기'});
    const notice = page.locator('.travel-notice.error');
    for (let attempt = 0; dropTravel && attempt < 24; attempt++) {
      await roll.click();
      await expect(page.getByRole('dialog').or(notice)).toBeVisible({timeout: 20_000});
      if (dropTravel) {
        await page.getByRole('dialog').getByRole('button', {name: '닫기'}).click();
        await expect(roll).toBeEnabled({timeout: 20_000});
      }
    }
    expect(dropTravel).toBe(false);
    await expect(notice).toContainText('같은 추첨을 이어서');
    catalogSql("UPDATE destination SET access_level = 'MEMBER' WHERE slug = 'quy-nhon'");
    try {
      await notice.getByRole('button', {name: '다시 던지기'}).click();
      await expect(notice).toContainText('공항에서 다시 출발해 주세요.', {timeout: 20_000});
      const [lost, replay] = seen.slice(-2);
      expect(replay.key).toBe(lost.key);
      expect([lost.status, replay.status]).toEqual([201, 200]);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator(airportScene)).toBeVisible();
      await expect(roll).toBeEnabled();
      expect(await storedTrip(page)).toBeNull();
    } finally {
      catalogSql("UPDATE destination SET access_level = 'PUBLIC' WHERE slug = 'quy-nhon'");
    }
  });

  test('비회원은 회원 여행지의 비눗방울을 볼 수 없고 남의 세션은 없는 것으로 보인다', async ({page, playwright, baseURL}) => {
    await openAirport(page);
    const bubbles = await page.request.get('/api/destinations/bangkok/bubbles');
    expect(bubbles.status()).toBe(403);
    expect((await bubbles.json()).code).toBe('DESTINATION_FORBIDDEN');
    // Another guest's session is hidden as not found.
    const guest = await playwright.request.newContext({baseURL});
    await guest.get('/api/auth/me');
    const guestToken = (await guest.storageState()).cookies.find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
    const guestRoll = await guest.post('/api/travel/roll', {headers: {'X-XSRF-TOKEN': guestToken, 'Idempotency-Key': crypto.randomUUID()}});
    expect((await sessionStatus(page.request, (await guestRoll.json()).sessionId)).body.code).toBe('SESSION_NOT_FOUND');
    await guest.dispose();
    // A member's session is also hidden from guests outside the booking browser.
    const other = await memberRequest(playwright, baseURL!, `other-${Date.now()}`);
    const roll = await other.request.post('/api/travel/roll', {headers: {'X-XSRF-TOKEN': other.token, 'Idempotency-Key': crypto.randomUUID()}});
    const foreign = (await roll.json()).sessionId;
    const hidden = await sessionStatus(page.request, foreign);
    expect(hidden.status).toBe(404);
    expect(hidden.body.code).toBe('SESSION_NOT_FOUND');
    await other.request.dispose();
  });

  test('비회원은 서버 비눗방울을 평문으로 보고 신고하며, 작성하려 하면 로그인을 안내한다', async ({page, playwright, baseURL}) => {
    const author = await memberRequest(playwright, baseURL!, `author-${Date.now()}`);
    const content = `<img src=x onerror=alert(1)> 실서버 ${Date.now()}`;
    const posted = await author.request.post('/api/destinations/quy-nhon/bubbles', {data: {content}, headers: {'X-XSRF-TOKEN': author.token}});
    expect(posted.status()).toBe(201);
    await author.request.dispose();
    await openAirport(page);
    await rollUntil(page, 'travel');
    await depart(page, false);
    const list = page.getByRole('button', {name: /떠 있는 이야기/});
    await expect(list).toBeVisible({timeout: 30_000});
    await list.click();
    const review = page.getByRole('region', {name: '떠 있는 이야기'});
    const item = review.locator('article').filter({hasText: content});
    // Up to five earlier bubbles float up oldest first, 4.2 s apart, so the newest can take ~20 s.
    await expect(item).toBeVisible({timeout: 30_000});
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    const reports: Request[] = [];
    page.on('request', request => { if (request.url().includes('/reports')) reports.push(request); });
    await item.getByRole('button', {name: '신고'}).click();
    await page.getByLabel('신고 사유').fill('실서버 신고 검증');
    await page.getByRole('button', {name: '신고하기'}).click();
    await expect(page.getByText('신고를 접수했어요.')).toBeVisible();
    await expect(item).toHaveCount(0);
    expect(reports).toHaveLength(1);
    await page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'}).fill('비회원 작성 시도');
    await page.getByRole('button', {name: '비눗방울 날리기'}).click();
    await expect(page.getByRole('dialog', {name: '로그인'})).toBeVisible();
  });
});

test.describe('development server, member through the development login', () => {
  test.skip(live !== 'development', 'development server scenarios');

  async function devLogin(page: Page, subject: string) {
    await page.getByRole('button', {name: '로그인', exact: true}).click();
    await page.getByLabel('개발용 로그인 ID').fill(subject);
    await page.getByRole('button', {name: '개발용 로그인'}).click();
  }

  test('개발 로그인으로 가입해 닉네임을 정하고 회원 여행지와 비눗방울을 쓰고 로그아웃한다', async ({page}) => {
    const subject = `member-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await openAirport(page);
    await devLogin(page, subject);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await expect(nickname).toBeVisible();
    await nickname.getByLabel('닉네임').fill('바다 보는 사람');
    await nickname.getByRole('button', {name: '저장'}).click();
    await expect(page.getByRole('button', {name: '바다 보는 사람'})).toBeVisible();
    await expect(page.locator('.airport-board li[data-ready="true"]')).toHaveCount(6);

    const ticket = await rollUntil(page, 'travel');
    await expect(ticket).toContainText(/주사위 [1-6]/);
    const scene = await depart(page, false);
    expect(['bangkok', 'quy-nhon', 'japan-onsen', 'greek-island', 'hong-kong-park', 'morocco-desert']).toContain(scene);

    const composer = page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'});
    const send = page.getByRole('button', {name: '비눗방울 날리기'});
    await composer.fill('🌊'.repeat(101));
    await expect(send).toBeDisabled();
    await composer.fill('🌊'.repeat(100));
    await expect(send).toBeEnabled();
    const text = `실서버 회원 🌊 ${Date.now()}`;
    await composer.fill(text);
    await send.click();
    await expect(page.getByText('비눗방울을 띄웠어요.')).toBeVisible();
    const list = await page.request.get(`/api/destinations/${scene}/bubbles?limit=5`);
    expect((await list.json()).items[0]).toMatchObject({content: text, mine: true});

    await page.reload();
    await expect(page.locator(`[data-scene="${scene}"][data-rendered]`)).toBeVisible({timeout: 45_000});
    await page.getByRole('button', {name: /떠 있는 이야기/}).click({timeout: 30_000});
    await expect(page.getByRole('region', {name: '떠 있는 이야기'}).locator('article').filter({hasText: text}))
      .toContainText('내 이야기', {timeout: 30_000});

    await page.getByRole('button', {name: '‹ 공항으로 돌아가기'}).click();
    await expect(page.locator(airportScene)).toBeVisible({timeout: 30_000});
    await page.getByRole('button', {name: '바다 보는 사람'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible();
    await expect(page.locator('.airport-board li[data-ready="true"]')).toHaveCount(1);
    expect((await page.context().cookies()).some(cookie => cookie.name === 'XSRF-TOKEN')).toBe(true);
  });

  test('로그인이 풀린 회원 여행은 키를 지우지 않고 다시 로그인하면 이어진다', async ({page}) => {
    const subject = `resume-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await openAirport(page);
    await devLogin(page, subject);
    await page.getByRole('dialog', {name: '닉네임 설정'}).getByRole('button', {name: '닫기'}).click();
    await rollUntil(page, 'travel');
    const scene = await depart(page, false);
    const id = await storedTrip(page);
    // The login session disappears (a restart or deploy) while the tab keeps its trip key.
    await page.context().clearCookies({name: 'BREAKDOZE_SESSION'});
    await page.reload();
    const notice = page.locator('.travel-notice.error');
    await expect(notice).toContainText('로그인이 풀렸어요', {timeout: 30_000});
    expect(await storedTrip(page)).toBe(id);
    await notice.getByRole('button', {name: '로그인'}).click();
    await page.getByLabel('개발용 로그인 ID').fill(subject);
    await page.getByRole('button', {name: '개발용 로그인'}).click();
    await expect(page.locator(`[data-scene="${scene}"][data-rendered]`)).toBeVisible({timeout: 45_000});
  });

  test('429 뒤 새로고침해도 같은 추첨 키를 재사용한다', async ({page}) => {
    const keys: string[] = [];
    await openAirport(page);
    await page.route('**/api/travel/roll', async route => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) {
        await route.fulfill({status: 429, json: {code: 'RATE_LIMITED', message: '잠시 후 다시 시도해 주세요.'}});
      } else {
        await route.continue();
      }
    });
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.locator('.travel-notice.error')).toContainText('잠시 후 다시 시도해 주세요.');
    await page.reload();
    await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled();
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  test('다른 탭 로그인 뒤에는 미완료 추첨 키를 재사용하지 않는다', async ({page}) => {
    const keys: string[] = [];
    await openAirport(page);
    await page.route('**/api/travel/roll', async route => {
      keys.push(route.request().headers()['idempotency-key']);
      if (keys.length === 1) await route.abort('failed');
      else await route.continue();
    });
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.getByRole('button', {name: '다시 던지기'})).toBeVisible();
    const otherTab = await page.context().newPage();
    const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
    const login = await otherTab.request.post('/api/auth/dev-login', {
      data: {subject: `changed-roll-${Date.now()}`}, headers: {'X-XSRF-TOKEN': csrf},
    });
    expect(login.status()).toBe(200);
    await otherTab.close();
    await page.getByRole('button', {name: '다시 던지기'}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  test('종료된 추첨 재응답은 항공권을 열지 않는다', async ({page}) => {
    await openAirport(page);
    let first = true;
    await page.route('**/api/travel/roll', async route => {
      const response = await route.fetch();
      if (!first) {
        await route.fulfill({response});
        return;
      }
      first = false;
      const trip = await response.json();
      const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
      const ended = await page.request.post(`/api/travel/sessions/${trip.sessionId}/end`,
        {headers: {'X-XSRF-TOKEN': csrf}});
      expect(ended.status()).toBe(200);
      await route.abort('failed');
    });
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await page.getByRole('button', {name: '다시 던지기'}).click();
    await expect(page.locator('.travel-notice.error')).toContainText('이미 끝난 여행이에요', {timeout: 5_000});
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await storedTrip(page)).toBeNull();
  });

  test('회원 여행 중 로그아웃하면 계정 조회가 실패해도 공항과 비회원 상태를 표시한다', async ({page}) => {
    await openAirport(page);
    await devLogin(page, `logout-trip-${Date.now()}`);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await nickname.getByLabel('닉네임').fill('로그아웃 검증');
    await nickname.getByRole('button', {name: '저장'}).click();
    await departForMemberDestination(page);
    const accountCheck = await failAccountCheckLater(page);
    // The member's trip key goes at logout without asking the server to refuse the guest: a trip
    // lookup is never answered, and none may be sent.
    let tripLookups = 0;
    await page.route('**/api/travel/sessions/*', route => {
      if (route.request().method() === 'GET') tripLookups++;
      else return route.continue();
    });
    await page.getByRole('button', {name: '설정'}).click();
    await page.getByRole('button', {name: '내 계정'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible({timeout: 30_000});
    expect(accountCheck.gaveUp(), 'the guest screen waited for the account check').toBe(false);
    await expect(page.locator(airportScene)).toBeVisible({timeout: 30_000});
    await expect(page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'})).toHaveCount(0);
    expect(await storedTrip(page)).toBeNull();
    accountCheck.answer();
    await expect(page.locator('.travel-notice.error')).toBeVisible();
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible();
    expect(await storedTrip(page)).toBeNull();
    expect(tripLookups).toBe(0);
  });

  test('탈퇴 확인을 열어 둔 탭에서 다른 계정으로 바뀌면 삭제하지 않는다', async ({page}) => {
    await openAirport(page);
    const subject = `withdraw-target-${Date.now()}`;
    await devLogin(page, subject);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await nickname.getByLabel('닉네임').fill('처음 계정');
    await nickname.getByRole('button', {name: '저장'}).click();
    await page.getByRole('button', {name: '처음 계정'}).click();
    await page.getByRole('button', {name: '회원 탈퇴'}).click();
    const confirm = page.getByRole('dialog', {name: '회원 탈퇴'});
    await expect(confirm).toContainText('처음 계정');
    const otherTab = await page.context().newPage();
    const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
    const login = await otherTab.request.post('/api/auth/dev-login', {
      data: {subject: `different-${subject}`, nickname: '다른 계정'}, headers: {'X-XSRF-TOKEN': csrf},
    });
    expect(login.status()).toBe(200);
    await otherTab.close();
    await confirm.getByRole('button', {name: '탈퇴하기'}).click();
    await expect(page.locator('.travel-notice.error')).toContainText('이전 탈퇴 요청을 취소했어요');
    await expect(confirm).toHaveCount(0);
    expect((await (await page.request.get('/api/auth/me')).json()).member.nickname).toBe('다른 계정');
  });

  test('회원 탈퇴는 최근 로그인이면 바로 끝나고 비회원으로 돌아간다', async ({page}) => {
    const subject = `withdraw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await openAirport(page);
    await devLogin(page, subject);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await nickname.getByLabel('닉네임').fill('떠날 사람');
    await nickname.getByRole('button', {name: '저장'}).click();
    await departForMemberDestination(page);
    await page.route('**/api/auth/me', route => route.request().method() === 'GET'
      ? route.fulfill({status: 503, json: {code: 'INTERNAL_ERROR'}}) : route.continue());
    await page.getByRole('button', {name: '설정'}).click();
    await page.getByRole('button', {name: '내 계정'}).click();
    await page.getByRole('button', {name: '회원 탈퇴'}).click();
    const deleted = page.waitForResponse(response =>
      response.url().endsWith('/api/auth/me') && response.request().method() === 'DELETE');
    await page.getByRole('dialog', {name: '회원 탈퇴'}).getByRole('button', {name: '탈퇴하기'}).click();
    expect((await deleted).status()).toBe(204);
    await expect(page.locator('.travel-notice.error')).toContainText('탈퇴했어요');
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible();
    await expect(page.locator(airportScene)).toBeVisible();
    await expect(page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'})).toHaveCount(0);
    expect(await storedTrip(page)).toBeNull();
    await page.unroute('**/api/auth/me');
    const me = await (await page.request.get('/api/auth/me')).json();
    expect(me.authenticated).toBe(false);
  });

  test('꾸이년이 회원 전용으로 바뀐 뒤 그곳에서 로그아웃하면 장면을 닫고 전광판은 서버 카탈로그를 따른다', async ({page}) => {
    await openAirport(page);
    await devLogin(page, `catalog-logout-${Date.now()}`);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await nickname.getByLabel('닉네임').fill('카탈로그 검증');
    await nickname.getByRole('button', {name: '저장'}).click();
    await departForQuyNhon(page);
    catalogSql("UPDATE destination SET access_level = 'MEMBER' WHERE slug = 'quy-nhon'");
    try {
      // The account check fails after the logout; the scene must not depend on it.
      const accountCheck = await failAccountCheckLater(page);
      await page.getByRole('button', {name: '설정'}).click();
      await page.getByRole('button', {name: '내 계정'}).click();
      await page.getByRole('button', {name: '로그아웃'}).click();
      await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible({timeout: 30_000});
      expect(accountCheck.gaveUp(), 'the guest screen waited for the account check').toBe(false);
      await expect(page.locator(airportScene)).toBeVisible({timeout: 30_000});
      await expect(page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'})).toHaveCount(0);
      expect(await storedTrip(page)).toBeNull();
      accountCheck.answer();
      const quyNhon = page.locator('.airport-board li').filter({hasText: '꾸이년'});
      await expect(quyNhon).toHaveAttribute('data-ready', 'false');
      await expect(quyNhon).toContainText('회원 전용');
      await expect(page.locator('.airport-board li[data-ready="true"]')).toHaveCount(0);
    } finally {
      catalogSql("UPDATE destination SET access_level = 'PUBLIC' WHERE slug = 'quy-nhon'");
    }
  });

  // Logout, withdrawal and a roll in every order that leaves the old account's answer last.
  async function memberAtAirport(page: Page, name: string) {
    await openAirport(page);
    await devLogin(page, `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const nickname = page.getByRole('dialog', {name: '닉네임 설정'});
    await nickname.getByLabel('닉네임').fill(name);
    await nickname.getByRole('button', {name: '저장'}).click();
    await expect(page.getByRole('button', {name})).toBeVisible();
  }
  async function expectGuestAirport(page: Page) {
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible({timeout: 10_000});
    await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 10_000});
    await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 10_000});
    await expect(page.locator(airportScene)).toBeVisible();
    expect(await storedTrip(page)).toBeNull();
  }

  test('로그아웃 중 시작한 추첨의 응답이 로그아웃 뒤에 와도 추첨 화면에 멈추지 않는다', async ({page}) => {
    await memberAtAirport(page, '경합 하나');
    const logout = await holdRequests(page, '**/api/auth/logout', 'POST');
    const roll = await holdRequests(page, '**/api/travel/roll', 'POST');
    await page.getByRole('button', {name: '경합 하나'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await logout.arrived;
    await page.getByRole('dialog', {name: '내 계정'}).getByRole('button', {name: '닫기'}).click();
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await roll.arrived;
    const loggedOut = page.waitForResponse(response => response.url().endsWith('/api/auth/logout'));
    logout.release();
    expect((await loggedOut).status()).toBe(204);
    const rolled = page.waitForResponse(response => response.url().endsWith('/api/travel/roll'));
    roll.release();
    await rolled;
    await expectGuestAirport(page);
  });

  test('로그아웃 중 시작한 추첨의 항공권이 먼저 와도 로그아웃 뒤에는 닫힌다', async ({page}) => {
    await memberAtAirport(page, '경합 둘');
    const logout = await holdRequests(page, '**/api/auth/logout', 'POST');
    await page.getByRole('button', {name: '경합 둘'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await logout.arrived;
    await page.getByRole('dialog', {name: '내 계정'}).getByRole('button', {name: '닫기'}).click();
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 20_000});
    const loggedOut = page.waitForResponse(response => response.url().endsWith('/api/auth/logout'));
    logout.release();
    expect((await loggedOut).status()).toBe(204);
    await expectGuestAirport(page);
  });

  test('추첨 중 로그아웃하고 추첨 응답이 나중에 와도 공항으로 돌아온다', async ({page}) => {
    await memberAtAirport(page, '경합 셋');
    const roll = await holdRequests(page, '**/api/travel/roll', 'POST');
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await roll.arrived;
    await page.getByRole('button', {name: '경합 셋'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible();
    const rolled = page.waitForResponse(response => response.url().endsWith('/api/travel/roll'));
    roll.release();
    await rolled;
    await expectGuestAirport(page);
  });

  test('탈퇴 중 시작한 추첨의 응답이 탈퇴 뒤에 와도 추첨 화면에 멈추지 않는다', async ({page}) => {
    await memberAtAirport(page, '경합 넷');
    const withdrawal = await holdRequests(page, '**/api/auth/me', 'DELETE');
    const roll = await holdRequests(page, '**/api/travel/roll', 'POST');
    await page.getByRole('button', {name: '경합 넷'}).click();
    await page.getByRole('button', {name: '회원 탈퇴'}).click();
    await page.getByRole('dialog', {name: '회원 탈퇴'}).getByRole('button', {name: '탈퇴하기'}).click();
    await withdrawal.arrived;
    await page.getByRole('dialog', {name: '회원 탈퇴'}).getByRole('button', {name: '닫기'}).click();
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await roll.arrived;
    const deleted = page.waitForResponse(response =>
      response.url().endsWith('/api/auth/me') && response.request().method() === 'DELETE');
    withdrawal.release();
    expect((await deleted).status()).toBe(204);
    await expect(page.locator('.travel-notice.error')).toContainText('탈퇴했어요');
    const rolled = page.waitForResponse(response => response.url().endsWith('/api/travel/roll'));
    roll.release();
    await rolled;
    await page.locator('.travel-notice.error').getByRole('button', {name: '닫기'}).click();
    await expectGuestAirport(page);
  });

  /** Lets the server finish each roll, then holds its answer until released. */
  async function delayRollAnswers(page: Page) {
    const rolls: {status: number; arrived: Promise<void>; release: () => void; delivered: Promise<void>}[] = [];
    const waiting: (() => void)[] = [];
    await page.route('**/api/travel/roll', async route => {
      const response = await route.fetch();
      let release!: () => void;
      let delivered!: () => void;
      const entry = {status: response.status(), arrived: Promise.resolve(), release: () => release(),
        delivered: new Promise<void>(resolve => { delivered = resolve; })};
      const held = new Promise<void>(resolve => { release = resolve; });
      rolls.push(entry);
      waiting.splice(0).forEach(wake => wake());
      await held;
      await route.fulfill({response}).catch(() => undefined);
      delivered();
    });
    const nth = async (index: number) => {
      while (rolls.length <= index) await new Promise<void>(resolve => waiting.push(resolve));
      return rolls[index];
    };
    return {rolls, nth};
  }

  test('회원 추첨 응답이 늦는 사이 로그아웃해도 새 게스트 추첨이 되고, 늦은 응답은 화면과 잠금을 바꾸지 않는다', async ({page}) => {
    await memberAtAirport(page, '늦은 응답 하나');
    const answers = await delayRollAnswers(page);
    const roll = page.getByRole('button', {name: '주사위 던지기'});
    await roll.click();
    const member = await answers.nth(0);
    expect(member.status).toBe(201);
    await page.getByRole('button', {name: '늦은 응답 하나'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await expect(page.getByRole('button', {name: '로그인', exact: true})).toBeVisible();
    await expect(roll).toBeEnabled({timeout: 10_000});
    await roll.click();
    const guest = await answers.nth(1);
    expect(guest.status).toBe(201);
    // The member's answer arrives while the guest roll is still waiting: nothing may change.
    member.release();
    await member.delivered;
    await expect(page.getByRole('button', {name: '여행지 뽑는 중…'})).toBeDisabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    guest.release();
    await guest.delivered;
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 10_000});
    expect(answers.rolls).toHaveLength(2);
  });

  test('회원 추첨 응답이 늦는 사이 탈퇴하면 늦은 응답은 무시되고 게스트로 다시 추첨할 수 있다', async ({page}) => {
    await memberAtAirport(page, '늦은 응답 둘');
    const answers = await delayRollAnswers(page);
    const roll = page.getByRole('button', {name: '주사위 던지기'});
    await roll.click();
    const member = await answers.nth(0);
    expect(member.status).toBe(201);
    await page.getByRole('button', {name: '늦은 응답 둘'}).click();
    await page.getByRole('button', {name: '회원 탈퇴'}).click();
    await page.getByRole('dialog', {name: '회원 탈퇴'}).getByRole('button', {name: '탈퇴하기'}).click();
    await expect(page.locator('.travel-notice.error')).toContainText('탈퇴했어요');
    await page.locator('.travel-notice.error').getByRole('button', {name: '닫기'}).click();
    await expectGuestAirport(page);
    // The member's answer is still held: the guest must be able to roll anyway.
    await expect(roll).toBeEnabled({timeout: 10_000});
    await roll.click();
    const guest = await answers.nth(1);
    expect(guest.status).toBe(201);
    member.release();
    await member.delivered;
    // The old roll finishing must not unlock the new one or open its ticket.
    await expect(page.getByRole('button', {name: '여행지 뽑는 중…'})).toBeDisabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    guest.release();
    await guest.delivered;
    await expect(page.getByRole('dialog')).toBeVisible({timeout: 10_000});
    expect(answers.rolls).toHaveLength(2);
  });

  test('게스트 여행 중 같은 탭에서 로그인했다가 로그아웃하면 게스트 여행이 이어진다', async ({page}) => {
    await openAirport(page);
    await rollUntil(page, 'travel');
    const scene = await depart(page, false);
    const id = await storedTrip(page);
    expect(id).not.toBeNull();
    await page.getByRole('button', {name: '설정'}).click();
    await page.getByRole('dialog', {name: '여행 설정'}).getByRole('button', {name: '로그인'}).click();
    await page.getByLabel('개발용 로그인 ID').fill(`guest-trip-${Date.now()}`);
    await page.getByRole('button', {name: '개발용 로그인'}).click();
    await page.getByRole('dialog', {name: '닉네임 설정'}).getByRole('button', {name: '닫기'}).click();
    await page.getByRole('button', {name: '설정'}).click();
    await page.getByRole('button', {name: '내 계정'}).click();
    await page.getByRole('button', {name: '로그아웃'}).click();
    await expect(page.locator(`[data-scene="${scene}"][data-rendered]`)).toBeVisible({timeout: 45_000});
    expect(await storedTrip(page)).toBe(id);
    expect((await sessionStatus(page.request, id!)).status).toBe(200);
    await page.reload();
    await expect(page.locator(`[data-scene="${scene}"][data-rendered]`)).toBeVisible({timeout: 45_000});
  });
});
