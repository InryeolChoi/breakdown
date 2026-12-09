import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((error as {code?: string}).code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});

const {httpApi} = await import('../components/travel/http-api.ts');
const {TravelApiError, codePoints} = await import('../components/travel/api-types.ts');

type Call = {method: string; url: string; headers: Record<string, string>; body?: string};
type Reply = {status: number; body?: unknown; headers?: Record<string, string>; setToken?: string} | 'network';

/** A fake browser: `document.cookie` holds XSRF-TOKEN and `fetch` answers from a queue. */
function server(t: TestContext, replies: Reply[], token?: string) {
  const calls: Call[] = [];
  let cookie = token ? `XSRF-TOKEN=${token}` : '';
  const previous = {fetch: globalThis.fetch, document: Object.getOwnPropertyDescriptor(globalThis, 'document')};
  Object.defineProperty(globalThis, 'document', {configurable: true, value: {get cookie() { return cookie; }}});
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({method: init.method!, url, headers: init.headers as Record<string, string>, body: init.body as string | undefined});
    const reply = replies.shift();
    if (!reply) throw new Error(`unexpected request ${init.method} ${url}`);
    if (reply === 'network') throw new TypeError('fetch failed');
    if (reply.setToken) cookie = `XSRF-TOKEN=${reply.setToken}`;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {status: reply.status, headers: reply.headers});
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = previous.fetch;
    if (previous.document) Object.defineProperty(globalThis, 'document', previous.document);
    else delete (globalThis as {document?: unknown}).document;
  });
  return calls;
}

const session = {
  sessionId: '129c8d3c-c6a8-4d91-bb7f-e50aebef9822', outcome: 'TRAVEL', diceFace: 2,
  destination: {slug: 'quy-nhon', name: '베트남 꾸이년 해변', code: 'UIH', sceneKey: 'quy-nhon'},
  startedAt: '2026-12-06T03:00:00Z', endedAt: null,
};

test('roll sends the Idempotency-Key and the CSRF cookie value as X-XSRF-TOKEN', async t => {
  const calls = server(t, [{status: 201, body: session}], 'token-1');
  const result = await httpApi.roll({key: 'k-1', testOutcome: 'home'});
  assert.equal(result.sessionId, session.sessionId);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, '/api/travel/roll');
  assert.equal(calls[0].headers['Idempotency-Key'], 'k-1');
  assert.equal(calls[0].headers['X-XSRF-TOKEN'], 'token-1');
  // The development preview never reaches the server.
  assert.equal(calls[0].body, undefined);
});

test('a state change without a CSRF cookie fetches /auth/me first', async t => {
  const calls = server(t, [
    {status: 200, body: {authenticated: false, member: null, loginProviders: []}, setToken: 'fresh'},
    {status: 200, body: session},
  ]);
  await httpApi.end(session.sessionId);
  assert.deepEqual(calls.map(call => `${call.method} ${call.url}`), ['GET /api/auth/me', `POST /api/travel/sessions/${session.sessionId}/end`]);
  assert.equal(calls[1].headers['X-XSRF-TOKEN'], 'fresh');
});

test('CSRF_INVALID refreshes the token once and retries with the new value', async t => {
  const calls = server(t, [
    {status: 403, body: {code: 'CSRF_INVALID', message: '요청을 확인할 수 없어요.'}},
    {status: 200, body: {authenticated: false, member: null, loginProviders: []}, setToken: 'new'},
    {status: 201, body: {id: 'b1', content: '안녕', createdAt: '2026-12-06T03:00:00Z', expiresAt: '2026-12-07T03:00:00Z', mine: true}},
  ], 'stale');
  const bubble = await httpApi.postBubble('quy-nhon', {content: '안녕'});
  assert.equal(bubble.content, '안녕');
  assert.equal(calls[0].headers['X-XSRF-TOKEN'], 'stale');
  assert.equal(calls[2].headers['X-XSRF-TOKEN'], 'new');
  assert.deepEqual(JSON.parse(calls[2].body!), {content: '안녕'});
});

test('contract errors keep their code; network, 5xx, 429 and code-less answers are transient', async t => {
  server(t, [
    {status: 410, body: {code: 'SESSION_ENDED', message: '이미 끝난 여행이에요.'}},
    {status: 403, body: {code: 'DESTINATION_FORBIDDEN', message: '회원만 갈 수 있는 여행지예요.'}},
    {status: 500, body: {code: 'INTERNAL_ERROR', message: '잠시 문제가 생겼어요.'}},
    {status: 429, body: {code: 'RATE_LIMITED', message: '요청이 너무 많아요.'}, headers: {'Retry-After': '30'}},
    {status: 502, body: {message: 'Spring 서버에 연결할 수 없어요.'}},
    'network',
  ]);
  const failures: InstanceType<typeof TravelApiError>[] = [];
  for (let i = 0; i < 6; i++) {
    try { await httpApi.session('s'); assert.fail('expected an error'); }
    catch (error) { assert.ok(error instanceof TravelApiError); failures.push(error); }
  }
  assert.deepEqual(failures.map(error => [error.status, error.code ?? null, error.transient]), [
    [410, 'SESSION_ENDED', false],
    [403, 'DESTINATION_FORBIDDEN', false],
    [500, 'INTERNAL_ERROR', true],
    [429, 'RATE_LIMITED', true],
    [502, null, true],
    [null, null, true],
  ]);
  assert.equal(failures[0].message, '이미 끝난 여행이에요.');
  assert.equal(failures[3].retryAfter, 30);
});

test('list responses are unwrapped and bubbles ask for the visible count', async t => {
  const calls = server(t, [
    {status: 200, body: {items: [{slug: 'bangkok', name: '방콕', code: 'BKK', sceneKey: 'bangkok', type: 'TRAVEL', diceFace: 1, accessLevel: 'MEMBER', accessible: false}]}},
    {status: 200, body: {items: []}},
  ]);
  const catalog = await httpApi.destinations();
  assert.equal(catalog[0].accessible, false);
  assert.deepEqual(await httpApi.bubbles('stay-home', 5), []);
  assert.equal(calls[1].url, '/api/destinations/stay-home/bubbles?limit=5');
});

test('social login is a browser navigation to the provider path', () => {
  assert.equal(httpApi.loginUrl('google'), '/api/oauth2/authorization/google');
  assert.equal(httpApi.loginUrl('apple'), '/api/oauth2/authorization/apple');
});

test('development login is not built in unless asked for outside production', () => {
  assert.equal(process.env.NEXT_PUBLIC_DEV_LOGIN, undefined);
  assert.equal(httpApi.devLogin, undefined);
});

test('length is counted in code points like the server', () => {
  assert.equal(codePoints('🌊🌊'), 2);
  assert.equal('🌊🌊'.length, 4);
  assert.equal(codePoints('가'.repeat(100)), 100);
});
