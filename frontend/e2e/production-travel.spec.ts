import {expect, test} from '@playwright/test';

const cases = [
  {name: 'public travel reaches Quy Nhon and returns to the airport', random: .9,
    ticket: '베트남 꾸이년 해변', departure: '출발하기', scene: 'quy-nhon'},
  {name: 'a cancelled flight reaches the room and returns to the airport', random: .01,
    ticket: '오늘의 항공편은 결항되었습니다.', departure: '내 방으로', scene: 'stay-home'},
];

for (const travel of cases) {
  test(travel.name, async ({page}) => {
    await page.goto('/');
    const airport = page.locator('[data-scene="airport"][data-rendered]');
    const roll = page.getByRole('button', {name: '주사위 던지기'});
    await expect(airport).toBeVisible({timeout: 30_000});
    await expect(roll).toBeEnabled();
    // Control the public roll in the browser so both outcomes run without a preview URL.
    await page.evaluate(random => { Math.random = () => random; }, travel.random);
    await roll.click();
    await expect(page.getByRole('dialog')).toContainText(travel.ticket);
    await page.getByRole('button', {name: travel.departure}).click();
    const destination = page.locator(`[data-scene="${travel.scene}"][data-rendered]`);
    await expect(destination).toBeVisible({timeout: 45_000});
    await page.getByRole('button', {name: /공항으로 돌아가기/}).click();
    await expect(airport).toBeVisible({timeout: 30_000});
    await expect(roll).toBeEnabled();
  });
}
