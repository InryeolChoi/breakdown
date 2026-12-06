import {expect, test, type Locator, type Page} from '@playwright/test';

test.use({actionTimeout: 15_000});

async function arrive(page: Page, destination: string) {
  await page.goto(`/?previewTrip=${destination}`);
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator(`[data-scene="${destination}"][data-rendered]`);
  await expect(world).toBeVisible({timeout: 45_000});
  await expect(page.locator('.coast-arrival')).toBeHidden({timeout: 15_000});
  return world;
}

async function position(world: Locator, axis: 'x' | 'z') {
  return Number(await world.getAttribute(`data-player-${axis}`));
}

async function walkTo(page: Page, key: 'w' | 'a' | 's' | 'd', value: number) {
  const axis = key === 'a' || key === 'd' ? 'x' : 'z';
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({axis, value, decreases}) => {
      const coordinate = document.querySelector('[data-scene][data-rendered]')?.getAttribute(`data-player-${axis}`);
      return coordinate != null && (decreases ? Number(coordinate) < value : Number(coordinate) > value);
    }, {axis, value, decreases: key === 'a' || key === 'w'}, {timeout: 25_000});
  } finally {
    await page.keyboard.up(key);
  }
}

test('제거된 두 여행지의 탭을 새로고침하면 공항에서 다시 출발할 수 있다', async ({page}) => {
  await page.goto('/?previewTrip=beach');
  await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 30_000});
  for (const slug of ['alps-train', 'china-teahouse']) {
    await page.evaluate(slug => {
      sessionStorage.setItem('breakdoze-current-trip', slug);
      localStorage.setItem('breakdoze-travel-mock-v1', JSON.stringify({
        member: null, reports: [], bubbles: {},
        sessions: [{
          sessionId: slug, outcome: 'TRAVEL', diceFace: 4, endedAt: null,
          destination: {slug, sceneKey: slug, name: slug, code: 'OLD'},
        }],
      }));
    }, slug);
    await page.reload();
    const recovery = page.getByRole('alert').filter({hasText: '공항에서 다시 출발해 주세요.'});
    await expect(recovery).toBeVisible({timeout: 30_000});
    await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible({timeout: 30_000});
    expect(await page.evaluate(() => sessionStorage.getItem('breakdoze-current-trip'))).toBeNull();
    await recovery.getByRole('button', {name: '닫기'}).click();
  }
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  await expect(page.locator('[data-scene="quy-nhon"][data-rendered]')).toBeVisible({timeout: 45_000});
  await page.reload();
  await expect(page.locator('[data-scene="quy-nhon"][data-rendered]')).toBeVisible({timeout: 45_000});
});

for (const destination of ['bangkok', 'greek-island']) {
  test(`${destination}에서 바닥을 누르면 걸어간다`, async ({page, isMobile}) => {
    const world = await arrive(page, destination);
    const canvas = world.locator('canvas');
    const bounds = (await canvas.boundingBox())!;
    const floor = isMobile
      ? {x: bounds.width * .67, y: bounds.height * .67}
      : {x: bounds.width * .70, y: bounds.height * .72};
    const startX = await position(world, 'x');
    const startZ = await position(world, 'z');
    if (isMobile) await canvas.tap({position: floor});
    else await canvas.click({position: floor});
    await expect.poll(async () => Math.hypot(
      await position(world, 'x') - startX, await position(world, 'z') - startZ,
    )).toBeGreaterThan(.35);
  });
}

test('산토리니에서 계단을 걸어 내려가 유람선을 가운데 찍으면 점수가 높다', async ({page, isMobile}) => {
  test.skip(isMobile, '계단 접근은 데스크톱 키보드로 검증합니다.');
  test.setTimeout(150_000);
  const world = await arrive(page, 'greek-island');
  await walkTo(page, 'a', -11.68);
  await walkTo(page, 'w', -4.75);
  await walkTo(page, 'd', -3.32);
  await walkTo(page, 'w', -10.25);
  await walkTo(page, 'd', -2.3);
  await page.getByRole('button', {name: '칼데라 사진 찍기'}).click();
  const game = page.getByRole('region', {name: '풍경 사진 게임'});
  const shutter = game.getByRole('button', {name: '사진 찍기'});

  async function shoot(low: number, high: number) {
    const button = (await shutter.boundingBox())!;
    await page.waitForFunction(({low, high}) => {
      const mark = document.querySelector<HTMLElement>('.stone-meter span');
      const value = Number.parseFloat(mark?.style.left ?? '');
      return value >= low && value <= high;
    }, {low, high}, {timeout: 25_000});
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  }

  await shoot(0, 10);
  await expect(game.getByRole('status')).toContainText('★☆☆☆☆');
  await shoot(48, 50);
  await expect(game.getByRole('status')).toContainText('★★★★★');
});

test('홍콩에서 코스터에 걸어가 타면 첫 커브에서도 좌석 방향을 바라본다', async ({page, isMobile}) => {
  test.skip(isMobile, '탑승 위치 접근은 데스크톱 키보드로 검증합니다.');
  test.setTimeout(150_000);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  const world = await arrive(page, 'hong-kong-park');
  await walkTo(page, 'd', 14.33);
  await walkTo(page, 'w', 7.25);
  await page.getByRole('button', {name: '롤러코스터 타기'}).click();
  await expect(world).toHaveAttribute('data-activity', 'coaster');
  await expect(world).toHaveAttribute('data-vista', 'first');
  await expect.poll(() => position(world, 'z'), {timeout: 25_000}).toBeLessThan(-1);
  await expect.poll(async () => Number(await world.getAttribute('data-seat-view-yaw-error') ?? Infinity)).toBeLessThan(.1);
  await expect.poll(() => position(world, 'x'), {timeout: 25_000}).toBeLessThan(12);
  await expect.poll(async () => Number(await world.getAttribute('data-seat-view-yaw-error') ?? Infinity)).toBeLessThan(.1);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await expect.poll(async () => Number(await world.getAttribute('data-seat-view-yaw-error') ?? Infinity)).toBeLessThan(.1);
});

test('온천에서 과녁까지 걸어가 눈덩이 라운드를 반복하고 돌아온다', async ({page, isMobile}) => {
  test.skip(isMobile, '과녁 접근은 데스크톱 키보드로 검증합니다.');
  await arrive(page, 'japan-onsen');
  await walkTo(page, 's', -.7);
  await walkTo(page, 'd', 2.9);
  await page.getByRole('button', {name: '눈덩이 던지기'}).click();
  const game = page.getByRole('region', {name: '눈덩이 과녁 게임'});
  for (let round = 0; round < 4; round++) {
    if (round > 0) await game.getByRole('button', {name: '다시 하기'}).click();
    for (let shot = 0; shot < 3; shot++) {
      await game.getByRole('button', {name: '눈덩이 던지기'}).click();
    }
    await expect(game.getByRole('status')).toContainText('세 번 던져');
  }
  await game.getByRole('button', {name: '그만하기'}).click();
  await page.getByRole('button', {name: '‹ 공항으로 돌아가기'}).click();
  await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible();
});

test('여행 종료 기록이 실패해도 공항으로 돌아가고 새로고침해도 여행이 다시 열리지 않는다', async ({page}) => {
  await arrive(page, 'quy-nhon');
  // The mock answers 404 for an unknown session, standing in for a failed end request.
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('breakdoze-travel-mock-v1')!);
    localStorage.setItem('breakdoze-travel-mock-v1', JSON.stringify({...store, sessions: []}));
  });
  await page.getByRole('button', {name: '‹ 공항으로 돌아가기'}).click();
  const airport = page.locator('[data-scene="airport"][data-rendered]');
  await expect(airport).toBeVisible({timeout: 30_000});
  await expect(page.locator('.travel-notice.error')).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('breakdoze-current-trip'))).toBeNull();
  await page.reload();
  await expect(airport).toBeVisible({timeout: 30_000});
  await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled();
});

test('삭제된 여행지 복구 중 종료 기록이 실패해도 저장소 오류 대신 공항 안내를 보여준다', async ({page}) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fail-mock-write') !== 'true') return;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'breakdoze-travel-mock-v1') throw new Error('write failed');
      return setItem.call(this, key, value);
    };
  });
  await page.goto('/');
  await expect(page.getByRole('button', {name: '주사위 던지기'})).toBeEnabled({timeout: 30_000});
  await page.evaluate(() => {
    sessionStorage.setItem('fail-mock-write', 'true');
    sessionStorage.setItem('breakdoze-current-trip', 'old-trip');
    localStorage.setItem('breakdoze-travel-mock-v1', JSON.stringify({
      member: null, reports: [], bubbles: {},
      sessions: [{sessionId: 'old-trip', outcome: 'TRAVEL', diceFace: 6, endedAt: null,
        destination: {slug: 'china-teahouse', sceneKey: 'china-teahouse', name: '중국 전통 찻집', code: 'OLD'}}],
    }));
  });
  await page.reload();
  const notice = page.locator('.travel-notice.error');
  await expect(notice).toContainText('공항에서 다시 출발해 주세요.', {timeout: 30_000});
  await expect(notice).not.toContainText('브라우저 저장소');
  await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible({timeout: 30_000});
  expect(await page.evaluate(() => sessionStorage.getItem('breakdoze-current-trip'))).toBeNull();
});

for (const destination of ['bangkok', 'greek-island']) {
  test(`${destination}에서 하늘을 누르면 걷지 않는다`, async ({page, isMobile}) => {
    const world = await arrive(page, destination);
    const canvas = world.locator('canvas');
    const bounds = (await canvas.boundingBox())!;
    const sky = {x: bounds.width * .5, y: bounds.height * .18};
    const startX = await position(world, 'x');
    const startZ = await position(world, 'z');
    if (isMobile) await canvas.tap({position: sky});
    else await canvas.click({position: sky});
    await page.waitForTimeout(1_500);
    expect(Math.hypot(await position(world, 'x') - startX, await position(world, 'z') - startZ)).toBeLessThan(.05);
  });
}

test('홍콩 코스터에서 내리면 1인칭 표시가 사라지고 다시 걸을 수 있다', async ({page, isMobile}) => {
  test.skip(isMobile, '탑승 위치 접근은 데스크톱 키보드로 검증합니다.');
  test.setTimeout(180_000);
  const world = await arrive(page, 'hong-kong-park');
  await walkTo(page, 'd', 14.33);
  await walkTo(page, 'w', 7.25);
  await page.getByRole('button', {name: '롤러코스터 타기'}).click();
  await expect(world).toHaveAttribute('data-vista', 'first');
  await expect(world).toHaveAttribute('data-seat-view-yaw-error', /\d/);
  const leave = page.getByRole('button', {name: '내리기'});
  await expect(leave).toBeVisible({timeout: 120_000});
  await leave.click();
  await expect(world).toHaveAttribute('data-activity', '');
  await expect(world).toHaveAttribute('data-vista', '');
  await expect(world).not.toHaveAttribute('data-seat-view-yaw-error', /.*/);
  const x = await position(world, 'x');
  await walkTo(page, 'a', x - .5);
});
