import {expect, test, type Page} from '@playwright/test';

// The five new places, reached through the airport flow with the development preview. Each check
// places the traveler beside one signature activity (the development-only `travelTest` hook on the
// scene element), uses it, and leaves; then returns to the airport.
type Check = {slug: string; scene: string; arrival: string; to: [number, number, number]; prompt: string; state: string; leave?: boolean};

const checks: Check[] = [
  {slug: 'bangkok', scene: 'bangkok', arrival: '루프탑 리조트', to: [-5.4, -.1, Math.PI], prompt: '선베드에 눕기', state: 'lying', leave: true},
  {slug: 'japan-onsen', scene: 'japan-onsen', arrival: '눈 내리는 노천온천', to: [5.4, 3.2, .8], prompt: '온천에 몸 담그기', state: 'sitting', leave: true},
  {slug: 'greek-island', scene: 'greek-island', arrival: '칼데라 절벽 마을', to: [-7.3, -1.9, Math.PI], prompt: '선베드에 눕기', state: 'lying', leave: true},
  {slug: 'morocco-desert', scene: 'morocco-desert', arrival: '별이 쏟아지는 사막 캠프', to: [-.9, 4.3, Math.PI], prompt: '모닥불 앞에 앉기', state: 'sitting', leave: true},
  {slug: 'hong-kong-park', scene: 'hong-kong-park', arrival: '바닷가 놀이동산', to: [-2.9 + 1, -6, -Math.PI / 2], prompt: '벤치에 앉아 구경하기', state: 'sitting', leave: true},
];

async function arrive(page: Page, slug: string, scene: string) {
  await page.goto(`/?previewTrip=${slug}`);
  await page.getByRole('button', {name: '주사위 던지기'}).click();
  await page.getByRole('button', {name: '출발하기'}).click();
  const skip = page.getByRole('button', {name: '연출 건너뛰기'});
  await skip.or(page.locator(`[data-scene="${scene}"][data-rendered]`)).first().waitFor({timeout: 45_000});
  if (await skip.isVisible()) await skip.click();
  await page.waitForSelector(`[data-scene="${scene}"][data-rendered]`, {timeout: 60_000});
}

for (const check of checks) {
  test(`${check.arrival}: 도착, 대표 활동, 공항 복귀`, async ({page}) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await arrive(page, check.slug, check.scene);
    await expect(page.locator('.coast-arrival h1')).toHaveText(check.arrival);
    await page.locator('.coast-arrival').waitFor({state: 'hidden', timeout: 45_000});
    const world = page.locator(`[data-scene="${check.scene}"]`);
    await page.evaluate(([x, z, heading]) => (document.querySelector('[data-scene]') as HTMLElement & {
      travelTest: {teleport(x: number, z: number, heading?: number): void};
    }).travelTest.teleport(x, z, heading), check.to);
    const prompt = page.locator('.exploration-action');
    await expect(prompt).toHaveText(check.prompt, {timeout: 10_000});
    await prompt.click();
    await expect(world).toHaveAttribute('data-player-state', check.state, {timeout: 10_000});
    if (check.leave) {
      await page.keyboard.press('q');
      await expect(world).toHaveAttribute('data-player-state', 'idle', {timeout: 10_000});
    }
    await page.getByRole('button', {name: '‹ 공항으로 돌아가기'}).click();
    await page.waitForSelector('[data-scene="airport"]', {timeout: 30_000});
    expect(errors).toEqual([]);
  });
}
