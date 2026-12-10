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

test('shared links show a large preview image, a canonical URL and a travel icon', async ({page, request}) => {
  const airport = 'https://breakdoze.com/og/breakdoze-airport-v1.jpg';
  const lounge = 'https://breakdoze.com/og/breakdoze-lounge-v1.jpg';
  const pages = [['/', airport], ['/privacy', airport], ['/terms', airport], ['/minimal', lounge], ['/spatial', lounge]];
  const meta = (key: string) => page.locator(`meta[property="${key}"], meta[name="${key}"]`).first().getAttribute('content');
  for (const [path, image] of pages) {
    await page.goto(path);
    expect(await meta('og:image'), path).toBe(image);
    expect(await meta('og:image:width'), path).toBe('1200');
    expect(await meta('og:image:height'), path).toBe('630');
    expect(await meta('og:url'), path).toBe(`https://breakdoze.com${path === '/' ? '' : path}`);
    expect(await meta('og:type'), path).toBe('website');
    expect(await meta('og:locale'), path).toBe('ko_KR');
    expect(await meta('og:title'), path).toBe(await page.title());
    expect(await meta('twitter:card'), path).toBe('summary_large_image');
    expect(await meta('twitter:image'), path).toBe(image);
    await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute('href', `https://breakdoze.com${path === '/' ? '' : path}`);
    await expect(page.locator('link[rel="icon"]').first(), path).toHaveAttribute('href', /favicon\.ico|icon/);
    await expect(page.locator('link[rel="apple-touch-icon"]'), path).toHaveAttribute('href', /apple-icon/);
  }
  for (const image of [airport, lounge]) {
    const response = await request.get(new URL(image).pathname);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/jpeg');
    expect((await response.body()).length).toBeLessThan(300_000);
    const size = await page.evaluate(async src => {
      const img = new Image(); img.src = src; await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, new URL(image).pathname);
    expect(size).toEqual([1200, 630]);
  }
  expect((await request.get('/favicon.ico')).status()).toBe(200);
});

test.describe('age question and legal pages', () => {
  // An empty browser: no age answer stored yet (playwright.config.ts stores one for the other scenarios).
  test.use({storageState: {cookies: [], origins: []}});

  test('the first roll asks the age question once and an under-14 answer does not roll', async ({page}) => {
    await page.goto('/');
    await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible({timeout: 30_000});
    const roll = page.getByRole('button', {name: '주사위 던지기'});
    await expect(roll).toBeEnabled();
    await page.evaluate(() => { Math.random = () => .9; });

    await roll.click();
    const question = page.getByRole('dialog', {name: '이용 연령 확인'});
    await expect(question).toContainText('만 14세 이상만 이용할 수 있어요.');
    await question.getByRole('button', {name: '만 14세 미만이에요'}).click();
    await expect(question.getByRole('alert')).toHaveText('만 14세 미만은 이용할 수 없어요.');
    await expect(question.getByRole('button', {name: '만 14세 이상이에요'})).toHaveCount(0);
    await question.getByRole('button', {name: '닫기'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('breakdoze-age-confirmed'))).toBeNull();

    await roll.click();
    await page.getByRole('dialog', {name: '이용 연령 확인'}).getByRole('button', {name: '만 14세 이상이에요'}).click();
    await expect(page.getByRole('dialog')).toContainText('베트남 꾸이년 해변');
    expect(await page.evaluate(() => localStorage.getItem('breakdoze-age-confirmed'))).toBe('true');

    // Answered once: after a reload the roll goes straight to the ticket.
    await page.reload();
    await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible({timeout: 30_000});
    await page.evaluate(() => { Math.random = () => .01; });
    await page.getByRole('button', {name: '주사위 던지기'}).click();
    await expect(page.getByRole('dialog')).toContainText('오늘의 항공편은 결항되었습니다.');
  });

  test('login asks the age question first and links the terms and the privacy policy', async ({page}) => {
    await page.goto('/');
    await page.getByRole('button', {name: '로그인', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAccessibleName('이용 연령 확인');
    await expect(dialog.getByRole('link', {name: '이용약관'})).toHaveAttribute('href', '/terms');
    await dialog.getByRole('button', {name: '만 14세 이상이에요'}).click();
    // The same dialog goes on to the login form, with the links again.
    await expect(dialog.getByRole('textbox')).toBeVisible();
    await expect(dialog.getByRole('link', {name: '이용약관'})).toHaveAttribute('href', '/terms');
    await expect(dialog.getByRole('link', {name: '개인정보 처리방침'})).toHaveAttribute('href', '/privacy');
    await expect(dialog.getByRole('link', {name: '개인정보 처리방침'})).toHaveAttribute('target', '_blank');
  });

  test('the airport describes the service and links the terms and the privacy policy', async ({page}) => {
    await page.goto('/');
    const intro = page.getByRole('region', {name: '히든라운지 국제공항'});
    await expect(intro).toContainText('주사위로 여행지를 뽑아 3D로 둘러보고');
    await intro.getByRole('link', {name: '개인정보 처리방침'}).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('개인정보 처리방침');
    await expect(page.getByRole('link', {name: 'dlsfuf0316@gmail.com'}).first()).toHaveAttribute('href', 'mailto:dlsfuf0316@gmail.com');
    await expect(page.getByText('openid', {exact: true})).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await page.getByRole('link', {name: '이용약관'}).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('이용약관');
    await expect(page.getByRole('heading', {name: '제4조 (이용 자격과 연령 확인)'})).toBeVisible();
    await page.getByRole('link', {name: '← 히든라운지로 돌아가기'}).click();
    await expect(page.locator('[data-scene="airport"][data-rendered]')).toBeVisible({timeout: 30_000});
  });
});
