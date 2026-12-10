import {expect, test} from '@playwright/test';

test('a rejected chat message stays in the composer until a confirmed send', async ({page}) => {
  await page.route('**/api/rooms', route => route.fulfill({
    json: [{id: 1, name: '점심메뉴방', openAt: '10:00', closeAt: '11:30'}],
  }));
  await page.route('**/api/anonymoususer', route => route.fulfill({
    json: {id: 1, nickname: '오리', status: 'ACTIVE'},
  }));
  const content = '안녕' + '😀'.repeat(58);
  const sent: string[] = [];
  let acknowledge: (() => void) | undefined;
  await page.routeWebSocket('**/ws/rooms/1', socket => {
    socket.onMessage(message => {
      sent.push(String(message));
      if (sent.length === 1) {
        socket.send(JSON.stringify({type: 'ERROR', status: 429, message: '잠시 후 다시 보내 주세요.'}));
        return;
      }
      if (sent.length === 2) {
        acknowledge = () => socket.send(JSON.stringify({
          id: '123e4567-e89b-12d3-a456-426614174000', roomId: 1, authorId: 1, nickname: '오리', content,
          sentAt: '2026-11-24T11:00:00', expiresAt: '2026-11-24T11:40:00',
        }));
        return;
      }
      socket.send(JSON.stringify({type: 'ERROR', status: 403, message: '방 운영 시간이 끝났어요.'}));
      void socket.close({code: 1008, reason: 'policy'});
    });
  });
  await page.goto('/minimal');
  await page.getByRole('button', {name: '채팅', exact: true}).click();
  await page.getByRole('button', {name: '점심메뉴방 입장'}).click();
  const composer = page.getByRole('textbox', {name: '메시지'});
  await expect(composer).toBeEnabled();
  const emptyConversation = page.getByText('아직 대화가 없어요.');
  await expect(emptyConversation).toBeVisible();
  await composer.fill(content + '!');
  await composer.press('Enter');
  await expect(page.getByText('메시지는 60자 이내로 입력해 주세요.')).toBeVisible();
  await expect(composer).toHaveValue(content + '!');
  expect(sent).toEqual([]);
  await composer.fill(content);
  await composer.dispatchEvent('keydown', {key: 'Enter', isComposing: true});
  expect(sent).toEqual([]);
  await composer.press('Enter');
  await expect(page.getByText('잠시 후 다시 보내 주세요.')).toBeVisible();
  await expect(composer).toHaveValue(content, {timeout: 1500});
  await composer.press('Enter');
  await expect.poll(() => sent.length).toBe(2);
  expect(sent).toEqual([JSON.stringify({content}), JSON.stringify({content})]);
  await composer.fill('다음 메시지');
  acknowledge?.();
  await expect(page.getByRole('log').getByText(content)).toBeVisible();
  await expect(emptyConversation).toBeHidden();
  await expect(composer).toHaveValue('다음 메시지');
  await composer.press('Enter');
  await expect(page.getByText('방 운영 시간이 끝났어요.')).toBeVisible();
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveValue('다음 메시지');
  expect(sent).toHaveLength(3);
});

test('café is usable before choosing chat or a game', async ({page}) => {
  await page.goto('/minimal');
  await expect(page).toHaveTitle('히든라운지 (Breakdoze) — 잠깐 쉬어가는 곳');
  await expect(page.getByRole('heading', {name: '잠깐 쉬어요.'})).toBeVisible();
  await expect(page.getByLabel('닉네임')).toHaveCount(0);
  const shelf = page.getByRole('group', {name: '쉬는 방법', exact: true});
  await expect(shelf).toBeInViewport();
  const theme = page.locator('summary[aria-label="화면 분위기"]');
  await theme.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', {name: '온기'})).toHaveAttribute('aria-pressed', 'true');
  const glacier = page.getByRole('button', {name: '빙하'});
  await glacier.focus();
  await page.keyboard.press('Enter');
  await expect(glacier).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(theme).toBeFocused();
  await expect(page.getByRole('group', {name: '분위기 선택'})).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole('button', {name: '채팅', exact: true}).click();
  await expect(page.getByRole('heading', {name: '채팅방'})).toBeVisible();
  await expect(page.getByRole('list', {name: '지금 열린 방'}).getByRole('button').first()).toBeVisible();
  await page.getByRole('link', {name: '히든라운지', exact: true}).click();
  await expect(page.getByRole('heading', {name: '잠깐 쉬어요.'})).toBeVisible();
  const game = page.getByRole('button', {name: '게임', exact: true});
  await game.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name: '게임', exact: true})).toBeFocused();
  const mailPlane = page.getByRole('link', {name: /메일비행기/});
  await page.keyboard.press('Tab');
  await expect(mailPlane).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', {name: '선반 열기'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game).toBeFocused();
  await game.click();
  await mailPlane.click();
  await expect(page.getByRole('heading', {name: '메일비행기'})).toBeVisible();
});

test('a room sign opens bubbles and the cafe exit returns to the shelf', async ({page, isMobile}) => {
  await page.route('**/api/rooms', route => route.fulfill({
    json: [
      {id: 1, name: '점심메뉴방', openAt: '10:00', closeAt: '11:30'},
      {id: 2, name: '저녁메뉴방', openAt: '16:00', closeAt: '17:30'},
    ],
  }));
  await page.route('**/api/anonymoususer', route => {
    expect(route.request().postDataJSON()).toEqual({nickname: null});
    return route.fulfill({json: {id: 1, nickname: '도란오리', status: 'ACTIVE'}});
  });
  let sendExamples: (() => void) | undefined;
  await page.routeWebSocket('**/ws/rooms/2', socket => {
    socket.onMessage(payload => {
      const {content} = JSON.parse(String(payload));
      socket.send(JSON.stringify({
        id: content, roomId: 2, authorId: 1, nickname: '도란오리',
        content, sentAt: '2026-11-29T11:00:00', expiresAt: '2026-11-29T11:40:00',
      }));
    });
    sendExamples = () => {
      for (const number of [1, 2, 3, 4]) {
        socket.send(JSON.stringify({
          id: `guest-message-${number}`, roomId: 2, authorId: 2, nickname: '다른오리',
          content: `예시 ${number}`, sentAt: '2026-11-29T11:00:00', expiresAt: '2026-11-29T11:40:00',
        }));
      }
    };
  });

  await page.goto('/minimal');
  await page.getByRole('button', {name: '채팅', exact: true}).click();
  await expect(page.getByRole('list', {name: '지금 열린 방'}).getByRole('button')).toHaveCount(2);
  await expect(page.getByRole('textbox', {name: /닉네임/})).toHaveCount(0);
  const dinner = page.getByRole('button', {name: '저녁메뉴방 입장', exact: true});
  await expect(dinner).toHaveAccessibleDescription(/퇴근하고 먹고 싶은 메뉴를 나눠요.*17:30까지/);
  await dinner.click();
  await expect(page.getByRole('heading', {name: '저녁메뉴방'})).toBeVisible();
  await expect(page.getByText(/도란오리/)).toBeVisible();
  const bubbles = page.getByRole('log', {name: '지금 떠 있는 대화'});
  await expect(bubbles).toBeVisible();
  sendExamples?.();
  await expect(bubbles.locator('article:not([data-popped]):visible')).toHaveCount(isMobile ? 2 : 3);
  await expect(bubbles).not.toContainText('다른오리');
  await expect(page.getByRole('button', {name: '대화 보기'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: '카페로 돌아가기'})).toHaveCount(0);
  const composer = page.getByRole('textbox', {name: '메시지', exact: true});
  const send = page.getByRole('button', {name: '보내기', exact: true});
  await composer.fill('😀'.repeat(61));
  await expect(send).toBeDisabled();
  await composer.fill('😀'.repeat(60));
  await expect(send).toBeEnabled();
  for (const content of ['첫 번째 인사', '두 번째 인사', '세 번째 인사']) {
    await composer.fill(content);
    await send.click();
    await expect(bubbles.getByText(content, {exact: true})).toBeVisible();
  }
  await expect(bubbles.getByText('첫 번째 인사', {exact: true})).toBeVisible({timeout: 2000});
  await expect(bubbles.getByText('두 번째 인사', {exact: true})).toBeVisible();
  await expect(bubbles.getByText('예시 4', {exact: true})).toBeVisible();


  await page.getByRole('link', {name: '히든라운지', exact: true}).click();
  await expect(page.getByRole('heading', {name: '잠깐 쉬어요.'})).toBeVisible();
  await expect(page.getByRole('button', {name: '채팅', exact: true})).toBeFocused();
});

test.describe('chat age question', () => {
  // An empty browser: no age answer stored yet (playwright.config.ts stores one for the other scenarios).
  test.use({storageState: {cookies: [], origins: []}});

  test('a chat room asks the age question before the anonymous user is created and links the policies', async ({page}) => {
    await page.route('**/api/rooms', route => route.fulfill({json: [{id: 2, name: '저녁메뉴방', openAt: '16:00', closeAt: '17:30'}]}));
    let created = 0;
    await page.route('**/api/anonymoususer', route => {
      created++;
      return route.fulfill({json: {id: 1, nickname: '도란오리', status: 'ACTIVE'}});
    });
    await page.routeWebSocket('**/ws/rooms/2', () => {});

    await page.goto('/minimal');
    const policies = page.getByRole('navigation', {name: '약관과 정책'});
    await expect(policies.getByRole('link', {name: '이용약관'})).toHaveAttribute('href', '/terms');
    await expect(policies.getByRole('link', {name: '개인정보 처리방침'})).toHaveAttribute('href', '/privacy');
    await page.getByRole('button', {name: '채팅', exact: true}).click();
    const dinner = page.getByRole('button', {name: '저녁메뉴방 입장', exact: true});

    await dinner.click();
    const question = page.getByRole('dialog', {name: '이용 연령 확인'});
    await expect(question).toContainText('만 14세 이상만 이용할 수 있어요.');
    await expect(question.getByRole('link', {name: '이용약관'})).toHaveAttribute('target', '_blank');
    await question.getByRole('button', {name: '만 14세 미만이에요'}).click();
    await expect(question.getByRole('alert')).toHaveText('만 14세 미만은 이용할 수 없어요.');
    await expect(question.getByRole('button', {name: '만 14세 이상이에요'})).toHaveCount(0);
    await question.getByRole('button', {name: '닫기'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(created).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('breakdoze-age-confirmed'))).toBeNull();

    await dinner.click();
    await page.getByRole('dialog', {name: '이용 연령 확인'}).getByRole('button', {name: '만 14세 이상이에요'}).click();
    await expect(page.getByRole('heading', {name: '저녁메뉴방'})).toBeVisible();
    expect(created).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('breakdoze-age-confirmed'))).toBe('true');

    // The spatial café shows the same links.
    await page.goto('/spatial');
    await expect(page.getByRole('navigation', {name: '약관과 정책'}).getByRole('link', {name: '개인정보 처리방침'})).toBeVisible();
  });
});

test('both bubbles pop on contact while a distant bubble stays visible', async ({page}) => {
  await page.setViewportSize({width: 360, height: 620});
  await page.route('**/api/rooms', route => route.fulfill({
    json: [{id: 1, name: '점심메뉴방', openAt: '10:00', closeAt: '11:30'}],
  }));
  await page.route('**/api/anonymoususer', route => route.fulfill({
    json: {id: 1, nickname: '도란오리', status: 'ACTIVE'},
  }));
  let guests: (() => void) | undefined;
  await page.routeWebSocket('**/ws/rooms/1', socket => {
    function deliver(id: string, authorId: number, content: string) {
      socket.send(JSON.stringify({
        id, roomId: 1, authorId, nickname: '도란오리', content,
        sentAt: '2026-11-29T11:00:00', expiresAt: '2026-11-29T11:40:00',
      }));
    }
    guests = () => {
      deliver('guest-2', 2, '아래에서 천천히 떠오르는 투명한 방울');
      deliver('guest-0', 2, '위쪽 방울');
    };
    socket.onMessage(payload => deliver('own', 1, JSON.parse(String(payload)).content));
  });

  await Promise.all([page.waitForResponse('**/api/rooms'), page.goto('/minimal')]);
  await page.getByRole('button', {name: '채팅', exact: true}).click();
  await page.getByRole('button', {name: '점심메뉴방 입장'}).click();
  const composer = page.getByRole('textbox', {name: '메시지', exact: true});
  await expect(composer).toBeEnabled();
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.evaluate(() => { Math.random = () => .5; });
  guests?.();
  const field = page.getByRole('log', {name: '지금 떠 있는 대화'});
  await expect(field.getByText('아래에서 천천히 떠오르는 투명한 방울')).toBeVisible();
  await composer.fill('입력창에서 부풀어 올라온 투명한 방울');
  await composer.press('Enter');

  const popped = field.locator('article.bubble-burst');
  await expect(popped).toHaveCount(2, {timeout: 8000});
  await expect(popped).toContainText(['아래에서 천천히 떠오르는 투명한 방울', '입력창에서 부풀어 올라온 투명한 방울']);
  await expect(field.getByText('위쪽 방울')).toBeVisible();
  await expect(field.getByText('아래에서 천천히 떠오르는 투명한 방울')).toBeHidden();
  await expect(field.getByText('입력창에서 부풀어 올라온 투명한 방울')).toBeHidden();
  const distantBubble = field.getByRole('article').filter({hasText: '위쪽 방울'});
  const readTop = () => distantBubble.evaluate(node => node.getBoundingClientRect().top);
  const initialTop = await readTop();
  await expect.poll(readTop).toBeLessThan(initialTop - 5);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await expect(field.getByText('아래에서 천천히 떠오르는 투명한 방울')).toBeHidden();
  await expect(field.getByText('위쪽 방울')).toBeVisible();
});

test('the shelf remains usable when room loading fails or returns no rooms', async ({page}) => {
  let roomsAvailable = false;
  await page.route('**/api/rooms', async route => {
    await route.fulfill(roomsAvailable
      ? {json: []}
      : {status: 503, json: {message: '방 목록을 불러오지 못했어요.'}});
  });
  await page.goto('/minimal');
  await page.getByRole('button', {name: '채팅', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('방 목록을 불러오지 못했어요.');
  roomsAvailable = true;
  await page.getByRole('button', {name: '다시 시도'}).click();
  await expect(page.getByText('지금은 열린 방이 없어요.')).toBeVisible();
  await page.getByRole('button', {name: '선반 열기'}).click();
  await page.getByRole('button', {name: '명상', exact: true}).click();
  await expect(page.getByRole('heading', {name: '명상', exact: true})).toBeVisible();
});

test('mail plane delivers a shot and returns to the game shelf', async ({page, context, isMobile}) => {
  await page.goto('/games/mail-plane');
  await page.getByRole('button', {name: '시작', exact: true}).click({timeout: 60_000});
  const target = page.getByRole('button', {name: '표시된 동료에게 메일 날리기'});
  await expect(target).toBeVisible({timeout: 30_000});
  if (isMobile) {
    const bounds = await target.boundingBox();
    if (!bounds) throw new Error('The target arrow is outside the viewport');
    const point = {x: bounds.x + bounds.width / 2, y: bounds.y + 16};
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: point.x, y: point.y + 60}]});
    await expect(page.locator('[data-aligned=true]:visible')).toBeVisible({timeout: 20_000});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  } else {
    await expect(page.locator('[data-aligned=true]')).toBeVisible({timeout: 20_000});
    await page.getByRole('region', {name: '메일비행기 게임'}).press('Enter');
  }
  await expect(page.getByText('점수 · 1/5번')).toBeVisible();
  await expect(page.getByText(/배달 성공/)).toBeVisible({timeout: 20_000});
  await page.getByRole('link', {name: '게임 목록'}).click();
  await expect(page.getByRole('list', {name: '게임 목록'})).toBeVisible();
});

test('a failed report stays readable and preserves the reason for retry', async ({page, browser, baseURL}) => {
  const senderContext = await browser.newContext({baseURL});
  try {
    const sender = await senderContext.newPage();
    await Promise.all([page.goto('/minimal'), sender.goto('/minimal')]);
    await Promise.all([page, sender].map(async participant => {
      await participant.getByRole('button', {name: '채팅', exact: true}).click();
      await participant.getByRole('list', {name: '지금 열린 방'}).getByRole('button').first().click();
      await expect(participant.getByRole('textbox', {name: '메시지', exact: true})).toBeEnabled();
    }));
    const message = '베타 신고 검증 메시지';
    await sender.getByRole('textbox', {name: '메시지', exact: true}).fill(message);
    await sender.getByRole('button', {name: '보내기', exact: true}).click();
    await expect(page.getByRole('log', {name: '지금 떠 있는 대화'}).getByText(message)).toBeVisible();
    await expect(sender.getByRole('log', {name: '지금 떠 있는 대화'}).getByText('나', {exact: true})).toBeVisible();
    const article = page.getByRole('log', {name: '지금 떠 있는 대화'})
      .getByRole('article').filter({hasText: message});
    await article.getByRole('button', {name: '메시지 신고', exact: true}).click();
    const report = page.getByRole('dialog', {name: '이 메시지로 신고할까요?'});
    const reason = report.getByRole('textbox', {name: '신고 사유'});
    const submit = report.getByRole('button', {name: '신고하기'});
    await reason.fill('신고 처리 검증용');
    await page.route('**/api/rooms/*/reports', route => route.fulfill({
      status: 429, json: {message: '신고 요청이 너무 많아요. 잠시 후 다시 시도해주세요.'},
    }), {times: 1});
    await submit.click();
    await expect(report.getByRole('alert')).toHaveText(/신고 요청이 너무 많아요/);
    await expect(reason).toHaveValue('신고 처리 검증용');
    await expect(article.getByRole('button', {name: '신고됨'})).toHaveCount(0);
    await submit.click();
    await expect(report).toBeHidden();
    await expect(article.getByRole('button', {name: '신고됨'})).toBeDisabled();
    await expect(page.getByText('신고가 접수됐어요.', {exact: true})).toBeVisible();
  } finally {
    await senderContext.close();
  }
});
