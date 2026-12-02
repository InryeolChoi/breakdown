import {expect, test} from '@playwright/test';

test('비회원은 공항에서 해변으로 이동하고 물수제비를 한 뒤 귀환한다', async ({page}, info) => {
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
  await page.getByRole('button', {name: '연출 건너뛰기'}).click();
  await expect(page.locator('[data-scene="quy-nhon"][data-rendered] canvas')).toBeVisible();
  await expect(page.getByRole('heading', {name: '꾸이년 해변'})).toBeVisible();
  await page.screenshot({path: info.outputPath('beach.png')});
  await expect(page.getByText('파도 소리 듣다가 한참 쉬고 가요.')).toBeVisible();
  const dock = page.getByLabel('여행지에서 할 수 있는 일');
  await dock.getByRole('button', {name: '조개 줍기'}).click();
  await expect(page.getByText('작은 분홍 조개를 주웠어요.')).toBeVisible({timeout: 15_000});
  await dock.getByRole('button', {name: '해먹에 눕기'}).click();
  await expect(page.getByText('이대로 잠시 쉬어도 좋아요.')).toBeVisible({timeout: 15_000});
  await dock.getByRole('button', {name: '물수제비'}).click();
  await expect(page.getByRole('heading', {name: '물수제비'})).toBeVisible({timeout: 15_000});
  for (let shot = 0; shot < 3; shot++) await page.getByRole('button', {name: '돌 던지기'}).click();
  await expect(page.getByText(/세 번 던져 총 \d+번/)).toBeVisible();
  await page.getByRole('button', {name: '그만하기'}).click();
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
  await page.getByRole('button', {name: /비눗방울 남기기/}).click();
  await page.getByRole('textbox', {name: '비눗방울에 담을 말'}).fill('<b>비 오는 날!</b>');
  await page.getByRole('button', {name: '띄우기'}).click();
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
