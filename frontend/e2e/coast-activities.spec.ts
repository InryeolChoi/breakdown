import {expect, test, type Page} from '@playwright/test';

const timing = {timeout: 30_000, intervals: [125, 200]};
const coast = (page: Page) => page.locator('[data-scene="quy-nhon"][data-rendered]');
const action = (page: Page) => page.locator('.exploration-action');

async function enterBeach(page: Page) {
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  await expect(coast(page)).toBeVisible(timing);
  await expect(page.locator('.coast-arrival')).toBeHidden(timing);
}
const at = async (page: Page, axis: 'x' | 'z') => Number(await coast(page).getAttribute(`data-player-${axis}`));

async function drive(page: Page, key: string, until: () => Promise<void>) {
  await page.keyboard.down(key);
  try { await until(); } finally { await page.keyboard.up(key); }
}
async function cross(page: Page, axis: 'x' | 'z', value: number, increasing: boolean) {
  await page.waitForFunction(({axis, value, increasing}) => {
    const actor = document.querySelector<HTMLElement>('[data-scene="quy-nhon"][data-rendered]');
    const position = Number(actor?.getAttribute(`data-player-${axis}`));
    return actor && (increasing ? position > value : position < value);
  }, {axis, value, increasing}, {timeout: timing.timeout});
}
const past = (page: Page, key: string, axis: 'x' | 'z', n: number) =>
  drive(page, key, () => cross(page, axis, n, key === 's' || key === 'd'));

test('해먹 시점과 조작, 모래성 제작 및 이동 복귀', async ({page, isMobile}, info) => {
  test.skip(isMobile, '터치 입력 액티비티는 별도 체험 경로로 검증');
  test.setTimeout(180_000);
  const shaderErrors: string[] = [];
  page.on('console', msg => { if (msg.type() === 'error' && /shader/i.test(msg.text())) shaderErrors.push(msg.text()); });
  await enterBeach(page);
  const world = coast(page);
  await past(page, 'w', 'z', 13.48);
  await past(page, 'a', 'x', -20.15);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('해먹에 눕기', timing); });
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-vista', 'first');
  await page.screenshot({path: info.outputPath('01-hammock-vista.png')});
  await page.keyboard.press('v');
  await expect(world).toHaveAttribute('data-vista', 'third');
  await drive(page, 'a', async () => {
    await expect.poll(async () => Number(await world.getAttribute('data-rest-tilt')), timing).toBeGreaterThan(.14);
    await page.screenshot({path: info.outputPath('02-hammock-swing.png')});
  });
  await page.keyboard.press('e');
  await expect(world).not.toHaveAttribute('data-activity', 'hammock');
  await past(page, 's', 'z', await at(page, 'z') + .65);
  await page.reload();
  await expect(world).toBeVisible(timing);
  await expect(page.locator('.coast-arrival')).toBeHidden(timing);
  await past(page, 'w', 'z', 2.9);
  await past(page, 'a', 'x', -15.3);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('모래성 쌓기', timing); });
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-activity', 'sandcastle');
  await expect(action(page)).toHaveAccessibleName('양동이에 모래 담기');
  await page.screenshot({path: info.outputPath('03-sand-before.png')});
  for (let stage = 1; stage <= 6; stage++) {
    await page.keyboard.press('e');
    await expect(action(page)).toHaveAccessibleName('양동이 뒤집기', timing);
    await page.keyboard.press('e');
    await expect(world).toHaveAttribute('data-activity-progress', String(stage), timing);
    await expect(action(page)).toHaveAccessibleName(stage === 6 ? '일어나기' : '양동이에 모래 담기', timing);
    if (stage === 1 || stage === 3 || stage === 6) await page.screenshot({path: info.outputPath(`0${3 + stage}-sand-${stage}.png`)});
  }
  await page.keyboard.press('q');
  await expect(world).not.toHaveAttribute('data-activity', 'sandcastle');
  await past(page, 's', 'z', await at(page, 'z') + .7);
  expect(shaderErrors).toEqual([]);
});

test('전망 벤치 시점 전환, 출항·귀선과 하선 후 이동', async ({page, isMobile}, info) => {
  test.skip(isMobile, 'PC 항해 입력 검증');
  test.setTimeout(180_000);
  await enterBeach(page);
  const world = coast(page);
  const recordings = ['surf', 'splash'].map(name =>
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith(`/${name}.m4a`) && response.ok()));
  await page.getByRole('button', {name: '소리 켜기'}).click();
  await Promise.all(recordings);
  await past(page, 'w', 'z', 28.2);
  await past(page, 'd', 'x', 15.7);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('풍경 바라보며 앉기', timing); });
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-vista', 'first');
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.screenshot({path: info.outputPath('01-bench-vista.png')});
  await page.waitForTimeout(950);
  await page.screenshot({path: info.outputPath('01-bench-vista-wave.png')});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.getByRole('button', {name: '3인칭 시점'}).click();
  await expect(world).toHaveAttribute('data-vista', 'third');
  await page.keyboard.press('Escape');
  await past(page, 's', 'z', await at(page, 'z') + .65);
  await page.reload();
  await expect(world).toBeVisible(timing);
  await expect(page.locator('.coast-arrival')).toBeHidden(timing);
  await past(page, 'w', 'z', 2.05);
  await past(page, 'd', 'x', 21.77);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('어선 타기', timing); });
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-activity', 'boat');
  await expect(action(page)).toHaveAccessibleName('하선하기');
  await page.screenshot({path: info.outputPath('02-boat-berth.png')});
  const start = await at(page, 'z');
  await past(page, 'w', 'z', start - 11.5);
  expect(await at(page, 'z')).toBeLessThan(-25);
  await expect(action(page)).toHaveAccessibleName('선착장으로 돌아가기', timing);
  await page.screenshot({path: info.outputPath('03-boat-sailing.png')});
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-activity', 'boat');
  await drive(page, 's', async () => { await expect(action(page)).toHaveAccessibleName('하선하기', timing); });
  await page.keyboard.press('e');
  await expect(world).not.toHaveAttribute('data-activity', 'boat');
  await past(page, 's', 'z', await at(page, 'z') + 1);
  await page.screenshot({path: info.outputPath('04-boat-exit.png')});
});

async function joystick(page: Page) {
  const stick = page.locator('.world-stick');
  const touch = await page.context().newCDPSession(page);
  return async (dx: number, dy: number, until: () => Promise<void>) => {
    await expect(stick).toBeVisible();
    const bounds = (await stick.boundingBox())!;
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    try {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + dx, y: y + dy}]});
      await until();
    } finally {
      await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    }
  };
}

test('모바일 조이스틱으로 해먹까지 이동하고 눕고 흔든 뒤 다시 걷는다', async ({page, isMobile}, info) => {
  test.skip(!isMobile, '모바일 터치 입력');
  test.setTimeout(180_000);
  await enterBeach(page);
  const world = coast(page);
  const steer = await joystick(page);
  await steer(0, -34, () => cross(page, 'z', 13.48, false));
  await steer(-34, 0, () => cross(page, 'x', -20.15, false));
  await steer(0, -34, async () => { await expect(action(page)).toHaveAccessibleName('해먹에 눕기', timing); });
  await action(page).tap();
  await expect(world).toHaveAttribute('data-vista', 'first');
  await page.screenshot({path: info.outputPath('01-mobile-hammock.png')});
  await page.getByRole('button', {name: '3인칭 시점'}).tap();
  await steer(34, 0, async () => {
    await expect.poll(async () => Number(await world.getAttribute('data-rest-tilt')), timing).toBeGreaterThan(.14);
    await page.screenshot({path: info.outputPath('02-mobile-swing.png')});
  });
  await action(page).tap();
  await expect(world).not.toHaveAttribute('data-activity', 'hammock');
  const exit = await at(page, 'z');
  await steer(0, exit > 8.8 ? 34 : -34, async () => {
    await expect.poll(async () => Math.abs(await at(page, 'z') - exit), timing).toBeGreaterThan(.7);
  });
});

test('모바일에서 어선에 타고 항해한 뒤 선착장에 내린다', async ({page, isMobile}, info) => {
  test.skip(!isMobile, '모바일 터치 입력');
  test.setTimeout(180_000);
  await enterBeach(page);
  const world = coast(page);
  const steer = await joystick(page);
  await steer(0, -30, () => cross(page, 'z', 2.05, false));
  await steer(30, 0, () => cross(page, 'x', 21.77, true));
  await steer(0, -30, async () => { await expect(action(page)).toHaveAccessibleName('어선 타기', timing); });
  await action(page).tap();
  await expect(world).toHaveAttribute('data-activity', 'boat');
  const startZ = await at(page, 'z');
  await steer(0, -30, () => cross(page, 'z', startZ - 1.65, false));
  await expect(action(page)).toHaveAccessibleName('선착장으로 돌아가기');
  await page.screenshot({path: info.outputPath('03-mobile-sailing.png')});
  await steer(0, 30, async () => { await expect(action(page)).toHaveAccessibleName('하선하기', timing); });
  await action(page).tap();
  await expect(world).not.toHaveAttribute('data-activity', 'boat');
  const after = await at(page, 'z');
  await steer(0, 30, () => cross(page, 'z', after + .65, true));
});

test('카페 직원이 시간대에 따라 교대하고, 음료를 건네며 비치베드에서 쉰다', async ({page, isMobile}, info) => {
  test.skip(isMobile, 'PC 경로에서 주문과 캐릭터 자세를 검증');
  test.setTimeout(240_000);
  await page.clock.setFixedTime(new Date('2026-12-03T01:00:00Z'));
  await enterBeach(page);
  const world = coast(page);
  async function walkToCafe() {
    await past(page, 'w', 'z', 17.4);
    await past(page, 'd', 'x', 3.38);
  }
  await walkToCafe();
  await expect(action(page)).toHaveAccessibleName('안에게 음료 주문하기', timing);
  await page.keyboard.press('e');
  const menu = page.getByRole('dialog');
  await expect(menu).toContainText('안 · 좋은 아침이에요. 어떤 음료를 드릴까요?');
  await page.screenshot({path: info.outputPath('01-cafe-menu.png')});
  await menu.getByRole('button', {name: '아이스 연꽃차'}).click();
  await expect(world).toHaveAttribute('data-cafe-phase', 'handoff', timing);
  await page.screenshot({path: info.outputPath('02-cafe-serving.png')});
  await expect(world).toHaveAttribute('data-cafe-phase', 'drinking', timing);
  await page.screenshot({path: info.outputPath('03-cafe-drinking.png')});
  await expect(page.getByRole('status').filter({hasText: '아이스 연꽃차를 받아 한 모금 마셨어요.'})).toBeVisible(timing);
  await past(page, 's', 'z', await at(page, 'z') + .7);

  for (const [time, name] of [['2026-12-03T06:00:00Z', '마이'], ['2026-12-03T13:00:00Z', '타오']]) {
    await page.clock.setFixedTime(new Date(time));
    await page.reload();
    await expect(world).toBeVisible(timing);
    await expect(page.locator('.coast-arrival')).toBeHidden(timing);
    await walkToCafe();
    await expect(action(page)).toHaveAccessibleName(`${name}에게 음료 주문하기`, timing);
  }

  await page.reload();
  await expect(world).toBeVisible(timing);
  await expect(page.locator('.coast-arrival')).toBeHidden(timing);
  await past(page, 'w', 'z', 2.65);
  await past(page, 'a', 'x', -3.8);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('비치베드에 눕기', timing); });
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-player-state', 'lying', timing);
  await page.keyboard.press('v');
  await expect(world).toHaveAttribute('data-vista', 'third', timing);
  await page.screenshot({path: info.outputPath('04-beach-bed.png')});
  await page.keyboard.press('q');
  await past(page, 's', 'z', await at(page, 'z') + .55);
});

test('모바일에서 직원에게 음료를 주문하고 다시 걷는다', async ({page, isMobile}, info) => {
  test.skip(!isMobile, '모바일 카페 터치 흐름');
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date('2026-12-03T06:00:00Z'));
  await enterBeach(page);
  const world = coast(page);
  const steer = await joystick(page);
  await steer(0, -30, () => cross(page, 'z', 17.4, false));
  await steer(30, 0, () => cross(page, 'x', 3.38, true));
  await expect(action(page)).toHaveAccessibleName('마이에게 음료 주문하기', timing);
  await action(page).tap();
  const menu = page.getByRole('dialog');
  await menu.getByRole('button', {name: '코코넛 워터'}).tap();
  await expect(world).toHaveAttribute('data-cafe-phase', 'handoff', timing);
  await page.screenshot({path: info.outputPath('05-mobile-cafe.png')});
  await expect(page.getByRole('status').filter({hasText: '코코넛 워터를 받아 한 모금 마셨어요.'})).toBeVisible(timing);
  const served = await at(page, 'z');
  await steer(0, 30, () => cross(page, 'z', served + .7, true));
});

test('해변을 산책하는 방문객에게 말을 걸면 다른 대사로 답한다', async ({page, isMobile}, info) => {
  test.skip(isMobile, 'PC NPC 산책과 대화');
  test.setTimeout(140_000);
  await page.clock.setFixedTime(new Date('2026-12-03T06:00:00Z'));
  await enterBeach(page);
  const windRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/wind.m4a')) windRequests.push(request.url());
  });
  const waves = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/surf.m4a') && response.ok());
  await page.getByRole('button', {name: '소리 켜기'}).click();
  await waves;
  await past(page, 'w', 'z', 22.9);
  await past(page, 'd', 'x', 3.2);
  await expect(action(page)).toHaveAccessibleName('투에게 말 걸기', timing);
  await page.keyboard.press('e');
  const speech = coast(page).getByRole('status');
  await expect(speech).toContainText('햇볕이 강하면 야자수 아래 쉬었다 가요.');
  await expect(page.locator('.travel-notice').filter({hasText: '햇볕이 강하면'})).toHaveCount(0);
  await page.screenshot({path: info.outputPath('06-npc-conversation.png')});
  const before = (await speech.boundingBox())!.x;
  const view = {x: 760, y: 420};
  await page.mouse.move(view.x, view.y);
  await page.mouse.down();
  await page.mouse.move(view.x + 52, view.y, {steps: 8});
  await expect.poll(async () => Math.abs((await speech.boundingBox())!.x - before)).toBeGreaterThan(20);
  await page.screenshot({path: info.outputPath('06-npc-orbit.png')});
  await page.mouse.move(view.x, view.y, {steps: 8});
  await page.mouse.up();
  await page.keyboard.press('e');
  await expect(speech.filter({hasText: '얇은 끈이 달린 모자'})).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => {
    let elapsed = 0, last = 0;
    function frame(now: number) {
      if (last) elapsed += Math.min((now - last) / 1000, .045);
      last = now;
      if (elapsed > 4.2) resolve();
      else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  await page.screenshot({path: info.outputPath('07-npc-strolling.png')});
  await page.reload();
  await expect(coast(page)).toBeVisible(timing);
  await expect(page.locator('.coast-arrival')).toBeHidden(timing);
  await past(page, 'w', 'z', 2.9);
  await past(page, 'a', 'x', -9.5);
  await drive(page, 'w', async () => { await expect(action(page)).toHaveAccessibleName('다나에게 말 걸기', timing); });
  await page.keyboard.press('e');
  await expect(speech.filter({hasText: '작은 분홍 조개가 보여요.'})).toBeVisible();
  await page.screenshot({path: info.outputPath('08-npc-shore.png')});
  expect(windRequests).toEqual([]);
});
