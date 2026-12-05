import {expect, test, type Page} from '@playwright/test';

async function walk(page: Page, key: string, seconds: number, localizedKey?: string) {
  async function send(type: 'keydown' | 'keyup') {
    if (!localizedKey) {
      await page.keyboard[type === 'keydown' ? 'down' : 'up'](key);
      return;
    }
    await page.locator('body').dispatchEvent(type, {code: `Key${key.toUpperCase()}`, key: localizedKey});
  }
  await send('keydown');
  try {
    // Follow simulated frame time so a busy software renderer does not shorten the walk.
    await page.evaluate(duration => new Promise<void>(resolve => {
      let elapsed = 0;
      let last = 0;
      function frame(now: number) {
        if (last) elapsed += Math.min((now - last) / 1000, .045);
        last = now;
        if (elapsed >= duration) resolve();
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }), seconds);
  } finally {
    await send('keyup');
  }
}


test('비회원은 공항에서 해변으로 이동하고 물수제비를 한 뒤 귀환한다', async ({page}, info) => {
  test.skip(info.project.name === 'mobile', '터치 이동 경로는 별도 모바일 테스트에서 검증');
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const legacyRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) legacyRequests.push(request.url());
  });
  await page.goto('/?previewTrip=beach');
  await expect(page.getByRole('heading', {name: '자, 떠납시다!'})).toBeVisible();
  await expect(page.locator('[data-scene="airport"][data-rendered] canvas')).toBeVisible();
  await page.getByRole('button', {name: '소리 켜기'}).click();
  await expect(page.getByRole('button', {name: '소리 끄기'})).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', {name: '소리 끄기'}).click();
  await page.screenshot({path: info.outputPath('airport.png')});
  const board = page.getByRole('button', {name: '출국 전광판 보기'});
  if (await board.isVisible()) await board.click();
  await expect(page.locator('.airport-board li')).toHaveCount(6);
  await expect(page.getByText('탑승 가능')).toBeVisible();
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await expect(page.getByRole('dialog')).toContainText('주사위 2');
  await page.getByRole('button', {name: '출발하기'}).click();
  await expect(page.locator('[data-scene="quy-nhon"][data-rendered] canvas')).toBeVisible({timeout: 22000});
  await expect(page.getByRole('heading', {name: '꾸이년 해변'})).toBeVisible();
  await page.screenshot({path: info.outputPath('beach.png')});
  await expect(page.getByLabel('여행지에서 할 수 있는 일')).toHaveCount(0);
  const nearby = page.locator('.exploration-action');
  await expect(nearby).toBeHidden();

  const world = page.locator('[data-scene="quy-nhon"]');
  const at = (axis: 'x' | 'z') => world.getAttribute(`data-player-${axis}`).then(Number);
  async function approach(key: string, condition: () => Promise<void>) {
    await page.keyboard.down(key);
    try { await condition(); } finally { await page.keyboard.up(key); }
  }
  async function cross(key: string, axis: 'x' | 'z', value: number) {
    await approach(key, async () => {
      await page.waitForFunction(({axis, value, increasing}) => {
        const actor = document.querySelector<HTMLElement>('[data-scene="quy-nhon"][data-rendered]');
        const position = Number(actor?.getAttribute(`data-player-${axis}`));
        return actor && (increasing ? position > value : position < value);
      }, {axis, value, increasing: key === 's' || key === 'd'}, {timeout: 30000});
    });
  }

  const startZ = await at('z');
  await walk(page, 'w', .6, 'ㅈ');
  expect(startZ - await at('z')).toBeGreaterThan(.1);
  await cross('w', 'z', 13.48);
  await page.screenshot({path: info.outputPath('cafe.png')});
  await cross('a', 'x', -20.15);
  await approach('w', async () => { await expect(nearby).toHaveAccessibleName('해먹에 눕기', {timeout: 15000}); });
  await page.screenshot({path: info.outputPath('hammock.png')});
  await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', {bubbles: true, code: 'KeyE', key: 'ㄷ'})));
  await expect(page.getByText('좌우로 해먹을 흔들어 보세요', {exact: true})).toBeVisible();
  await expect(nearby).toHaveAccessibleName('일어나기');
  await page.screenshot({path: info.outputPath('22-hammock-rest.png')});
  await page.keyboard.press('Escape');
  await cross('s', 'z', 13.25);
  await cross('d', 'x', -6.55);
  await cross('w', 'z', 3.6);
  await cross('a', 'x', -26.35);
  await approach('w', async () => { await expect(nearby).toHaveAccessibleName('조개 줍기', {timeout: 25000}); });
  await nearby.click();
  await expect(page.getByText('작은 분홍 조개를 주웠어요.')).toBeVisible();
  await cross('s', 'z', 3.7);
  await cross('d', 'x', -8);
  await cross('w', 'z', 2.55);
  await cross('d', 'x', 12.4);
  await approach('w', async () => { await expect(nearby).toHaveAccessibleName('물수제비', {timeout: 18000}); });
  await expect(nearby).toHaveAccessibleName('물수제비');
  await nearby.click();
  await expect(page.getByRole('heading', {name: '물수제비'})).toBeVisible();
  await expect(nearby).toBeHidden();
  for (let shot = 0; shot < 3; shot++) await page.getByRole('button', {name: '돌 던지기'}).click();
  await expect(page.getByText(/세 번 던져 총 \d+번/)).toBeVisible();
  await page.getByRole('button', {name: '그만하기'}).click();
  const gameExitZ = Number(await world.getAttribute('data-player-z'));
  await walk(page, 's', .4);
  expect(Number(await world.getAttribute('data-player-z')) - gameExitZ).toBeGreaterThan(.4);
  await page.reload();
  await expect(page.locator('[data-scene="quy-nhon"][data-rendered] canvas')).toBeVisible();
  await page.getByRole('button', {name: '공항으로 돌아가기'}).click();
  await expect(page.locator('[data-scene="airport"][data-rendered] canvas')).toBeVisible();
  expect(legacyRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('결항 후 내 방에서 쉬고, 메일비행기와 회원 비눗방울을 사용한다', async ({page}, info) => {
  await page.goto('/?previewTrip=home');
  await page.getByRole('button', {name: '회원가입', exact: true}).click();
  await page.getByRole('textbox', {name: '닉네임'}).fill('여행자');
  await page.getByRole('button', {name: '체험 회원으로 시작'}).click();
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await expect(page.getByRole('dialog')).toContainText('오늘의 항공편은 결항되었습니다.');
  await page.getByRole('button', {name: '내 방으로'}).click();
  await expect(page.locator('[data-scene="stay-home"][data-rendered] canvas')).toBeVisible();
  await page.screenshot({path: info.outputPath('room.png')});
  const dock = page.getByLabel('여행지에서 할 수 있는 일');
  await dock.getByRole('button', {name: '이불 뒤집어쓰기'}).click();
  await expect(page.getByText('이불 속에서 잠깐 쉬어요.')).toBeVisible({timeout: 15_000});
  await page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'}).fill('<b>비 오는 날!</b>');
  await page.getByRole('button', {name: '비눗방울 날리기'}).click();
  const bubble = page.locator('.travel-bubble').filter({hasText: '<b>비 오는 날!</b>'});
  await expect(bubble).toBeVisible();
  await expect(bubble.locator('b')).toHaveCount(0);
  await bubble.getByRole('button', {name: '메시지 신고'}).click();
  await page.getByLabel('신고 사유').fill('로컬 체험 신고 검증');
  await page.getByRole('button', {name: '신고하기'}).click();
  await expect(bubble).toHaveCount(0);
  await dock.getByRole('button', {name: '종이비행기'}).click();
  await expect(page.getByRole('button', {name: '시작', exact: true})).toBeEnabled({timeout: 20_000});
  await page.getByRole('button', {name: '시작', exact: true}).click();
  await page.getByRole('button', {name: '내 방으로 돌아가기'}).click();
  await expect(page.locator('[data-scene="stay-home"][data-rendered] canvas')).toBeVisible();
  await page.getByRole('button', {name: '공항으로 돌아가기'}).click();
  await expect(page.getByRole('heading', {name: '자, 떠납시다!'})).toBeVisible();
});

test('공항의 카메라와 이동 입력, WebGL 복구, 저사양 설정을 확인한다', async ({page, isMobile}) => {
  await page.goto('/');
  const world = page.locator('[data-scene="airport"]');
  const canvas = world.locator('canvas');
  await expect(world).toHaveAttribute('data-rendered', '');
  const initial = await canvas.screenshot();
  if (isMobile) {
    await canvas.tap({position: {x: 165, y: 473}});
  } else {
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(520);
    await page.keyboard.up('ArrowUp');
  }
  await expect.poll(async () => (await canvas.screenshot()).equals(initial), {timeout: 4000}).toBe(false);
  if (!isMobile) {
    const counter = world.getByRole('button', {name: '의자에 앉기', exact: true});
    const before = await counter.boundingBox();
    await page.mouse.move(640, 465);
    await page.mouse.down();
    await page.mouse.move(705, 466, {steps: 8});
    await page.mouse.up();
    await expect.poll(async () => {
      const after = await counter.boundingBox();
      return after && before ? Math.hypot(after.x - before.x, after.y - before.y) : 0;
    }).toBeGreaterThan(5);
  }

  await canvas.evaluate(element => {
    const gl = (element as HTMLCanvasElement).getContext('webgl2');
    const extension = gl?.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('WebGL context-loss extension is unavailable');
    extension.loseContext();
  });
  await expect(page.getByText('3D 연결이 끊겼어요.')).toBeVisible();
  await page.getByRole('button', {name: '다시 열기'}).click();
  await expect(world).toHaveAttribute('data-rendered', '');
  await page.getByRole('button', {name: '설정', exact: true}).click();
  await page.getByRole('checkbox', {name: '저사양 그래픽'}).check();
  await page.getByRole('dialog').getByRole('button', {name: '닫기'}).click();
  await expect(world).toHaveAttribute('data-rendered', '');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('breakdoze-low'))).toBe('true');
});

test('꾸이년에서 터치로 길을 걷고 드래그와 확대 입력으로 시점을 바꾼다', async ({page, isMobile}, info) => {
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  await page.getByRole('button', {name: '연출 건너뛰기'}).click();
  const canvas = page.locator('[data-scene="quy-nhon"][data-rendered] canvas');
  await expect(canvas).toBeVisible();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-avatar', 'stylized');
  await expect(page.locator('.coast-arrival')).toBeHidden({timeout: 10000});
  await page.screenshot({path: info.outputPath(isMobile ? 'beach-mobile.png' : 'beach-pc.png')});
  const {width, height} = page.viewportSize()!;
  const before = await page.screenshot();
  const floor = {x: width * .50, y: height * .58};
  if (isMobile) await page.touchscreen.tap(floor.x, floor.y);
  else await page.mouse.click(floor.x, floor.y);
  await expect.poll(async () => (await page.screenshot()).equals(before)).toBe(false);
  // A fresh shot after movement verifies a different viewing angle through actual browser input.
  const walked = await page.screenshot();
  if (isMobile) {
    await expect(page.locator('.world-stick')).toBeVisible();
    await expect(page.locator('[data-action="jump"]')).toBeVisible();
    const session = await page.context().newCDPSession(page);
    const center = {x: width * .53, y: height * .48};
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [
      {x: center.x - 28, y: center.y, id: 1}, {x: center.x + 28, y: center.y, id: 2},
    ]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [
      {x: center.x - 81, y: center.y, id: 1}, {x: center.x + 81, y: center.y, id: 2},
    ]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  } else {
    await expect(page.locator('.world-stick')).toBeHidden();
    await page.mouse.move(width * .55, height * .52);
    await page.mouse.down();
    await page.mouse.move(width * .77, height * .49, {steps: 10});
    await page.mouse.up();
    await page.mouse.wheel(0, -315);
  }
  await expect.poll(async () => (await page.screenshot()).equals(walked)).toBe(false);
  await page.screenshot({path: info.outputPath('alternate-view.png')});
});

test('꾸이년 PC에서 카메라 기준 이동, 점프, 수영과 해변 복귀를 확인한다', async ({page}, info) => {
  test.skip(info.project.name === 'mobile', 'PC 키보드 이동과 점프 검증');
  test.setTimeout(180_000);
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  await page.getByRole('button', {name: '연출 건너뛰기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '');
  await expect.poll(() => world.getAttribute('data-avatar')).not.toBeNull();
  await expect(world).toHaveAttribute('data-avatar', 'stylized');
  const startX = Number(await world.getAttribute('data-player-x'));
  const startZ = Number(await world.getAttribute('data-player-z'));
  await page.mouse.move(700, 390); await page.mouse.down(); await page.mouse.move(770, 390, {steps: 8}); await page.mouse.up();
  await walk(page, 'w', .8);
  const turnedX = Number(await world.getAttribute('data-player-x'));
  const turnedZ = Number(await world.getAttribute('data-player-z'));
  expect(Math.hypot(turnedX - startX, turnedZ - startZ)).toBeGreaterThan(1.5);
  expect(Math.abs(turnedX - startX)).toBeGreaterThan(.4);
  await page.screenshot({path: info.outputPath('beach-camera-relative-walk.png')});
  await page.reload();
  await expect(world).toHaveAttribute('data-rendered', '');
  await expect(world).toHaveAttribute('data-avatar', 'stylized');
  await page.screenshot({path: info.outputPath('01-coast-idle.png')});
  async function captureWith(key: string, state: string, file: string, shift = false) {
    if (shift) await page.keyboard.down('Shift');
    await page.keyboard.down(key);
    try {
      await expect(world).toHaveAttribute('data-player-state', state);
      await page.screenshot({path: info.outputPath(file)});
    } finally {
      await page.keyboard.up(key);
      if (shift) await page.keyboard.up('Shift');
    }
  }
  await captureWith('w', 'walking', '02-coast-walk.png');
  await captureWith('w', 'running', '03-coast-run.png', true);
  await expect(world).toHaveAttribute('data-player-state', 'idle');
  await captureWith('Space', 'jumping', '04-coast-jump.png');
  await expect(world).toHaveAttribute('data-player-state', 'idle');
  await page.screenshot({path: info.outputPath('05-coast-landing.png')});
  if (info.project.name === 'desktop') {
    const recordings = ['/surf.m4a', '/splash.m4a'].map(file =>
      page.waitForResponse(response => response.url().endsWith(file) && response.ok()));
    await page.getByRole('button', {name: '소리 켜기'}).click();
    await Promise.all(recordings);
    await expect(page.getByRole('button', {name: '소리 끄기'})).toBeVisible();
  }
  const depth = () => world.getAttribute('data-water-depth').then(Number);
  async function walkUntil(key: string, check: () => Promise<void>) {
    await page.keyboard.down(key);
    try { await check(); } finally { await page.keyboard.up(key); }
  }
  await walkUntil('w', async () => {
    await expect.poll(depth, {timeout: 65000, intervals: [100]}).toBeGreaterThan(.21);
  });
  await expect.poll(depth).toBeLessThan(.83);
  await page.screenshot({path: info.outputPath('06-wading.png')});
  await walkUntil('w', async () => {
    await expect(world).toHaveAttribute('data-player-state', 'swimming', {timeout: 35000});
    await expect.poll(depth, {timeout: 20000}).toBeGreaterThan(1.25);
    await page.screenshot({path: info.outputPath('07-swimming.png')});
  });
  await page.screenshot({path: info.outputPath('08-floating.png')});
  await page.keyboard.press('e');
  await expect(world).toHaveAttribute('data-splashes', '1');
  await page.screenshot({path: info.outputPath('09-splash.png')});
  await expect.poll(async () => {
    if (await world.getAttribute('data-splashes') === '2') return 2;
    await page.keyboard.press('q');
    return Number(await world.getAttribute('data-splashes'));
  }).toBe(2);
  await page.screenshot({path: info.outputPath('10-splash-again.png')});
  await walkUntil('s', async () => {
    await expect.poll(depth, {timeout: 45000}).toBe(0);
  });
  await expect(world).toHaveAttribute('data-player-state', 'idle');
  await page.screenshot({path: info.outputPath('11-back-on-the-beach.png')});
});

test('메시지 입력 중 이동이 멈추고 모바일 조이스틱은 손을 떼면 해제된다', async ({page, isMobile}) => {
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  await page.getByRole('button', {name: '연출 건너뛰기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '');
  const input = page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'});
  const startX = await world.getAttribute('data-player-x');
  const startZ = await world.getAttribute('data-player-z');
  await input.focus();
  await page.keyboard.down('w'); await page.waitForTimeout(350); await page.keyboard.up('w');
  expect(await world.getAttribute('data-player-x')).toBe(startX);
  expect(await world.getAttribute('data-player-z')).toBe(startZ);
  if (isMobile) {
    await input.blur();
    const stick = page.locator('.world-stick');
    await expect(stick).toBeVisible();
    const rect = await stick.boundingBox();
    if (!rect) throw new Error('조이스틱을 찾을 수 없어요.');
    const session = await page.context().newCDPSession(page);
    const center = {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...center, id: 1}]});
    await session.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: center.x + 35, y: center.y - 35, id: 1}]});
    await expect.poll(() => world.getAttribute('data-player-state')).not.toBe('idle');
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect.poll(async () => {
      await page.waitForTimeout(150);
      return world.getAttribute('data-player-state');
    }).toBe('idle');
    await page.getByRole('button', {name: '점프', exact: true}).tap();
    await expect(world).toHaveAttribute('data-player-state', 'jumping');
    await expect(world).toHaveAttribute('data-player-state', 'idle');
  }
});

test('꾸이년에서 한글 조합을 마친 뒤 캐릭터가 비눗방울을 분다', async ({page}, info) => {
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '회원가입', exact: true}).click();
  await page.getByRole('textbox', {name: '닉네임'}).fill('여행자');
  await page.getByRole('button', {name: '체험 회원으로 시작'}).click();
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-avatar', 'stylized', {timeout: 20000});
  const input = page.getByRole('textbox', {name: '이곳에 남기고 싶은 이야기'});
  const message = '오늘 바다가 정말 맑아요.';
  if (info.project.name === 'desktop') {
    await page.keyboard.press('Enter');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(input).not.toBeFocused();
  }
  await input.fill(message);
  await input.dispatchEvent('keydown', {key: 'Enter', isComposing: true});
  await expect(input).toHaveValue(message);
  await input.press('Enter');
  await expect(world).toHaveAttribute('data-player-state', 'blowing-bubble');
  await expect(input).toHaveValue('');
  await expect(input).not.toBeFocused();
  await expect(world).toHaveAttribute('data-bubble-phase', 'released');
  await page.screenshot({path: info.outputPath('beach-bubble-release.png')});
  await expect(world).toHaveAttribute('data-player-state', 'idle');
  await page.screenshot({path: info.outputPath('beach-bubble.png')});
  await page.getByRole('button', {name: /떠 있는 이야기/}).click();
  await expect(page.getByText(message, {exact: true})).toBeVisible();
  const startZ = Number(await world.getAttribute('data-player-z'));
  await walk(page, 'w', .45);
  expect(startZ - Number(await world.getAttribute('data-player-z'))).toBeGreaterThan(.45);
});

test('꾸이년의 바위·나무·카페와 언덕에서 충돌하고 카메라가 벽을 피한다', async ({page}, info) => {
  test.skip(info.project.name === 'mobile', '키보드로 지정 경로 확인');
  test.setTimeout(180_000);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/?previewTrip=beach&physics=1');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '', {timeout: 22000});
  const coordinate = (axis: 'x' | 'y' | 'z') => world.getAttribute(`data-player-${axis}`).then(Number);
  const contact = () => world.getAttribute('data-contact');
  async function hold(key: string, action: () => Promise<void>) {
    await page.keyboard.down(key);
    try { await action(); } finally { await page.keyboard.up(key); }
  }
  const limits = {timeout: 32000, intervals: [100]};
  await hold('d', async () => { await expect.poll(() => coordinate('x'), limits).toBeGreaterThan(1.81); });
  await hold('w', async () => {
    await expect.poll(contact, limits).toBe('바위');
    await page.screenshot({path: info.outputPath('12-rock-collider.png')});
  });
  const beforeJump = await coordinate('y');
  await hold('w', async () => {
    await page.keyboard.press('Space');
    await expect.poll(() => coordinate('y')).toBeGreaterThan(beforeJump + .3);
    await expect(world).toHaveAttribute('data-player-state', 'jumping');
    await page.screenshot({path: info.outputPath('13-rock-jump.png')});
  });
  await expect.poll(() => world.getAttribute('data-player-state')).not.toBe('jumping');

  await page.reload();
  await expect(world).toHaveAttribute('data-rendered', '');
  await hold('w', async () => { await expect.poll(() => coordinate('z'), limits).toBeLessThan(24.95); });
  await hold('d', async () => {
    await expect.poll(contact, limits).toBe('야자수 줄기');
    await page.screenshot({path: info.outputPath('14-palm-collider.png')});
  });

  await page.reload();
  await expect(world).toHaveAttribute('data-rendered', '');
  await hold('d', async () => { await expect.poll(() => coordinate('x'), limits).toBeGreaterThan(3.8); });
  await hold('w', async () => {
    await expect.poll(contact, limits).toBe('카페 벽');
    expect(await coordinate('z')).toBeGreaterThan(14.3);
    await page.screenshot({path: info.outputPath('15-cafe-collider.png')});
  });
  await page.mouse.move(210, 365);
  await page.mouse.down();
  await page.mouse.move(730, 365, {steps: 16});
  await page.mouse.up();
  await expect.poll(() => world.getAttribute('data-camera-contact'), limits).toMatch(/카페/);
  await page.waitForTimeout(500);
  await page.screenshot({path: info.outputPath('16-camera-cafe.png')});

  await page.reload();
  await expect(world).toHaveAttribute('data-rendered', '');
  const lowPoint = await coordinate('y');
  await page.keyboard.down('Shift');
  try {
    await hold('d', async () => {
      await expect.poll(contact, {timeout: 52000, intervals: [100]}).toBe('밀집한 수풀');
      await page.screenshot({path: info.outputPath('25-dense-vegetation.png')});
    });
    await hold('s', async () => { await expect.poll(() => coordinate('z'), limits).toBeGreaterThan(30.8); });
    await hold('d', async () => {
      await expect.poll(contact, {timeout: 52000, intervals: [100]}).toBe('급경사');
      await expect.poll(() => coordinate('y')).toBeGreaterThan(lowPoint + .18);
      expect(await coordinate('x')).toBeLessThan(36);
      await page.screenshot({path: info.outputPath('17-hillside-collider.png')});
    });
  } finally { await page.keyboard.up('Shift'); }
});

test('여행자 정면과 옆모습을 확인하고 전망 벤치에 앉는다', async ({page}, info) => {
  test.setTimeout(120_000);
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '', {timeout: 22000});
  async function turn(distance: number) {
    await page.mouse.move(210, 390);
    await page.mouse.down();
    await page.mouse.move(210 + distance, 390, {steps: 10});
    await page.mouse.up();
  }
  if (info.project.name === 'desktop') {
    await turn(260);
    await page.screenshot({path: info.outputPath('19-traveler-side.png')});
    await turn(260);
    await page.screenshot({path: info.outputPath('20-traveler-front.png')});
    await page.reload();
    await expect(world).toHaveAttribute('data-rendered', '');
  }
  await page.keyboard.down('d');
  try {
    await expect.poll(() => world.getAttribute('data-player-x').then(Number),
      {timeout: 32000, intervals: [100]}).toBeGreaterThan(15.8);
  } finally { await page.keyboard.up('d'); }
  const nearby = page.locator('.exploration-action');
  await page.keyboard.down('w');
  try {
    await expect(nearby).toHaveAccessibleName('풍경 바라보며 앉기', {timeout: 32000});
  } finally { await page.keyboard.up('w'); }
  await page.keyboard.press('Space');
  await expect(world).toHaveAttribute('data-player-state', 'jumping');
  await page.keyboard.press('e');
  await expect(page.getByText('바다를 바라보며 잠시 쉬어요.')).toHaveCount(0);
  await expect(world).toHaveAttribute('data-player-state', 'idle');
  await page.keyboard.press('e');
  await expect(page.getByText('바다를 바라보며 잠시 쉬어요.')).toBeVisible();
  await page.screenshot({path: info.outputPath('21-sitting.png')});
  await expect(nearby).toHaveAccessibleName('일어나기');
  if (info.project.name === 'mobile') await page.getByRole('button', {name: '일어나기'}).tap();
  else await page.keyboard.press('q');
  await expect(nearby).toHaveAccessibleName('풍경 바라보며 앉기');
  await nearby.click();
  await expect(nearby).toHaveAccessibleName('일어나기');
  if (info.project.name === 'mobile') await page.getByRole('button', {name: '일어나기'}).tap();
  else await page.keyboard.press('Escape');
  const start = Number(await world.getAttribute('data-player-z'));
  if (info.project.name === 'mobile') {
    const stick = await page.locator('.world-stick').boundingBox();
    if (!stick) throw new Error('조이스틱이 없어요.');
    const cdp = await page.context().newCDPSession(page);
    const x = stick.x + stick.width / 2, y = stick.y + stick.height / 2;
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y, id: 1}]});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y + 29, id: 1}]});
    try {
      await expect.poll(() => world.getAttribute('data-player-z').then(Number)).toBeGreaterThan(start + .5);
    } finally {
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    }
  } else await walk(page, 's', .5);
  expect(Number(await world.getAttribute('data-player-z')) - start).toBeGreaterThan(.5);
});

test('부표 경계에서 수심과 수영 상태를 유지한 뒤 육지로 걸어 나온다', async ({page}, info) => {
  test.skip(info.project.name === 'mobile', 'PC 키보드로 해안의 기준 경로 확인');
  test.setTimeout(130_000);
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '', {timeout: 22000});
  const at = (axis: 'z' | 'y') => world.getAttribute(`data-player-${axis}`).then(Number);
  await page.keyboard.down('w');
  try {
    await expect(world).toHaveAttribute('data-contact', '경계', {timeout: 75000});
    const blockedAt = await at('z');
    await expect(world).toHaveAttribute('data-player-state', 'swimming');
    expect(Number(await world.getAttribute('data-water-depth'))).toBeGreaterThan(1);
    await page.screenshot({path: info.outputPath('24-buoy-boundary.png')});
    expect(Math.abs(await at('z') - blockedAt)).toBeLessThan(.12);
  } finally { await page.keyboard.up('w'); }
  await page.keyboard.down('s');
  try {
    await expect(world).toHaveAttribute('data-player-state', 'wading', {timeout: 35000});
    await expect(world).toHaveAttribute('data-player-state', 'walking', {timeout: 20000});
    expect(await at('z')).toBeGreaterThan(-4.9);
  } finally { await page.keyboard.up('s'); }
  await expect(world).toHaveAttribute('data-player-state', 'idle');
});

test('산책길의 수풀 각 덩어리 앞에서 몸이 멈추고 옆으로 지나간다', async ({page}, info) => {
  test.skip(info.project.name === 'mobile', 'PC 기준 접근');
  await page.goto('/?previewTrip=beach&physics=1');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const world = page.locator('[data-scene="quy-nhon"]');
  await expect(world).toHaveAttribute('data-rendered', '', {timeout: 22000});
  const coordinate = (axis: 'x' | 'z') => world.getAttribute(`data-player-${axis}`).then(Number);
  await walk(page, 's', .27);
  await page.keyboard.down('d');
  let edge = 0;
  try {
    await expect(world).toHaveAttribute('data-contact', '밀집한 수풀', {timeout: 12000});
    edge = await coordinate('x');
  } finally { await page.keyboard.up('d'); }
  expect(edge).toBeLessThan(4);
  await page.screenshot({path: info.outputPath('bush-contact.png')});
  expect(await coordinate('x')).toBeLessThan(4);
  await walk(page, 'a', .65);
  await page.keyboard.down('w');
  try { await expect.poll(() => coordinate('z'), {timeout: 20000, intervals: [100]}).toBeLessThan(27); }
  finally { await page.keyboard.up('w'); }
  await page.keyboard.down('d');
  try { await expect.poll(() => coordinate('x'), {timeout: 14000}).toBeGreaterThan(5.8); }
  finally { await page.keyboard.up('d'); }
});
