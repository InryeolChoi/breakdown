import {test, expect, type Page} from '@playwright/test';

const wait = {timeout: 45_000};
const world = (page: Page) => page.locator('[data-scene="quy-nhon"][data-rendered]');

async function enter(page: Page, legacy = false, avatar = legacy ? 'legacy' : '') {
  await page.clock.setFixedTime(new Date('2026-12-03T06:00:00Z'));
  await page.goto('/?previewTrip=beach' + (avatar ? '&avatar=' + avatar : ''));
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const skip = page.getByRole('button', {name: '연출 건너뛰기'});
  await expect(skip.or(world(page))).toBeVisible(wait);
  if (await skip.isVisible()) await skip.click();
  await expect(world(page)).toHaveAttribute('data-character-model', legacy ? 'legacy' : 'quaternius', wait);
  await expect(page.locator('.coast-arrival')).toBeHidden(wait);
}
async function move(page: Page, key: string, until: () => Promise<unknown>) {
  const shift = key === 'W';
  if (shift) await page.keyboard.down('Shift');
  await page.keyboard.down(key.toLowerCase());
  try { await until(); } finally {
    await page.keyboard.up(key.toLowerCase());
    if (shift) await page.keyboard.up('Shift');
  }
}
function axis(page: Page, key: 'x' | 'z') {
  return world(page).getAttribute(`data-player-${key}`).then(Number);
}
async function cross(page: Page, key: string, coordinate: 'x' | 'z', value: number, increasing: boolean) {
  await move(page, key, () => page.waitForFunction(({coordinate, value, increasing}) => {
    const element = document.querySelector<HTMLElement>('[data-scene="quy-nhon"][data-rendered]');
    const point = Number(element?.dataset[coordinate === 'x' ? 'playerX' : 'playerZ']);
    return increasing ? point > value : point < value;
  }, {coordinate, value, increasing}, wait));
}

test('새 해변 캐릭터가 걸음, 달리기, 점프, 착석, 눕기, 수영을 이어간다', async ({page, isMobile}, info) => {
  test.skip(isMobile, 'PC 동작 검증');
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  const canvas = world(page);
  const clip = (name: string) => expect(canvas).toHaveAttribute('data-character-clip', name, wait);
  const capture = (name: string) => page.screenshot({path: info.outputPath(name + '.png')});
  await clip('Idle_Neutral');
  await capture('01-idle');
  await move(page, 'w', async () => { await clip('Walk'); await capture('02-walk'); });
  await move(page, 'W', async () => { await clip('Run'); await capture('03-run'); });
  await page.keyboard.press('Space');
  await clip('jump');
  await capture('04-jump');
  await clip('land');
  await clip('Idle_Neutral');

  const prompt = page.locator('.exploration-action');
  await page.reload();
  await expect(canvas).toHaveAttribute('data-character-model', 'quaternius', wait);
  await cross(page, 'w', 'z', 28.2, false);
  await cross(page, 'd', 'x', 15.7, true);
  await move(page, 'w', () => expect(prompt).toHaveAccessibleName('풍경 바라보며 앉기', wait));
  await page.keyboard.press('e');
  await clip('sit');
  await page.keyboard.press('v');
  await expect(canvas).toHaveAttribute('data-vista', 'third');
  await capture('05-sit');
  await page.keyboard.press('q');
  await cross(page, 's', 'z', await axis(page, 'z') + .5, true);

  await page.reload();
  await expect(canvas).toHaveAttribute('data-character-model', 'quaternius', wait);
  await cross(page, 'W', 'z', 2.65, false);
  await cross(page, 'a', 'x', -3.8, false);
  await move(page, 'w', () => expect(prompt).toHaveAccessibleName('비치베드에 눕기', wait));
  await page.keyboard.press('e');
  await clip('lie');
  await page.keyboard.press('v');
  await expect(canvas).toHaveAttribute('data-vista', 'third');
  await capture('06-lie');

  await page.reload();
  await expect(canvas).toHaveAttribute('data-character-model', 'quaternius', wait);
  await cross(page, 'W', 'z', 3, false);
  await move(page, 'w', async () => { await clip('swim'); await capture('07-swim'); });
  await clip('tread');
  await capture('08-tread');
  await move(page, 's', () => expect(canvas).toHaveAttribute('data-player-state', 'walking', wait));
  await clip('Idle_Neutral');
  expect(errors).toEqual([]);
});

test('같은 해변에서 기존과 새 모델의 화면과 모바일 프레임을 비교한다', async ({browser, isMobile, contextOptions, baseURL}, info) => {
  test.skip(!isMobile, 'Pixel 7 에뮬레이션 설정에서 비교');
  test.setTimeout(150_000);
  const results = [];
  for (const legacy of [true, false]) {
    const context = await browser.newContext({...contextOptions, baseURL, reducedMotion: 'no-preference',
      isMobile: true, hasTouch: true, viewport: {width: 360, height: 800}, deviceScaleFactor: 1});
    try {
      const page = await context.newPage();
      const failed: string[] = [];
      page.on('pageerror', error => failed.push(error.message));
      page.on('requestfailed', request => { if (request.url().includes('/characters/')) failed.push(request.url()); });
      // The dev server's many chunks overflow the Performance resource buffer, so count bytes from the network events.
      const files: Promise<{name: string | undefined; transferBytes: number; bodyBytes: number}>[] = [];
      page.on('response', response => {
        if (!response.url().includes('/characters/')) return;
        if (!response.ok()) failed.push(response.url());
        files.push(response.finished().then(() => response.request().sizes()).then(sizes => ({
          name: response.url().split('/').at(-1),
          transferBytes: sizes.responseBodySize + sizes.responseHeadersSize,
          bodyBytes: sizes.responseBodySize})));
      });
      await enter(page, legacy);
      await page.screenshot({path: info.outputPath(legacy ? 'legacy.png' : 'quaternius.png')});
      const values = await page.evaluate(async () => {
        const intervals: number[] = [];
        await new Promise<void>(resolve => {
          let first = 0, previous = 0;
          function frame(now: number) {
            first ||= now;
            if (previous) intervals.push(now - previous);
            previous = now;
            if (now - first < 5000) requestAnimationFrame(frame);
            else resolve();
          }
          requestAnimationFrame(frame);
        });
        const median = [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)];
        const gl = document.querySelector<HTMLCanvasElement>('[data-scene="quy-nhon"] canvas')?.getContext('webgl2');
        const renderer = gl?.getExtension('WEBGL_debug_renderer_info');
        return {framesPerSecond: 1000 * intervals.length / intervals.reduce((a, b) => a + b, 0),
          medianFrameMs: median, frames: intervals.length, gpu: renderer ? gl?.getParameter(renderer.UNMASKED_RENDERER_WEBGL) : null,
          guestStates: document.querySelector<HTMLElement>('[data-scene="quy-nhon"]')?.dataset.guestStates};
      });
      const transferred = await Promise.all(files);
      expect(failed).toEqual([]);
      expect(values.frames).toBeGreaterThan(0);
      expect(values.guestStates?.split(',')).toHaveLength(8);
      expect(transferred).toHaveLength(legacy ? 0 : 3);
      results.push({legacy, ...values, files: transferred});
    } finally { await context.close(); }
  }
  await info.attach('coast-character-mobile.json', {contentType: 'application/json', body: JSON.stringify(results, null, 2)});
  console.log(JSON.stringify(results));
});

test('여성 플레이어 모델로 걷기, 달리기, 수영을 이어간다', async ({page, isMobile}, info) => {
  test.skip(isMobile, 'PC 동작 검증');
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page, false, 'casual');
  const canvas = world(page);
  await expect(canvas).toHaveAttribute('data-character-asset', 'casual');
  const clip = (name: string) => expect(canvas).toHaveAttribute('data-character-clip', name, wait);
  const capture = (name: string) => page.screenshot({path: info.outputPath(name + '.png')});
  await clip('Idle_Neutral');
  await capture('casual-01-idle');
  await move(page, 'w', async () => { await clip('Walk'); await page.waitForTimeout(600); await capture('casual-02-walk'); });
  await move(page, 'W', async () => { await clip('Run'); await page.waitForTimeout(600); await capture('casual-03-run'); });
  await cross(page, 'W', 'z', 3, false);
  await move(page, 'w', async () => { await clip('swim'); await page.waitForTimeout(800); await capture('casual-04-swim'); });
  expect(errors).toEqual([]);
});

test('캐릭터 파일을 받지 못하면 기존 캐릭터로 해변을 연다', async ({page, isMobile}) => {
  test.skip(isMobile, 'PC 동작 검증');
  await page.route('**/travel/quy-nhon/characters/*.glb', route => route.abort());
  await page.clock.setFixedTime(new Date('2026-12-03T06:00:00Z'));
  await page.goto('/?previewTrip=beach');
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const skip = page.getByRole('button', {name: '연출 건너뛰기'});
  await expect(skip.or(world(page))).toBeVisible(wait);
  if (await skip.isVisible()) await skip.click();
  await expect(world(page)).toHaveAttribute('data-character-model', 'legacy', wait);
});
