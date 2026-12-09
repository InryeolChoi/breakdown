import { destinations, diceFace, travelPolicy, type Slug } from './catalog';
import { TravelApiError, codePoints, type Bubble, type Member, type TravelApi, type TravelSession } from './api-types';

// Development-only browser simulation of the V2 API. It imitates the contract's shapes and error codes
// and never talks to Spring. `api.ts` selects it; production builds use `http-api.ts` unless told otherwise.
type StoredBubble = {id: string; text?: string; content?: string; createdAt: string};
type Store = {
  member: Member | null;
  profiles?: Member[];
  sessions: TravelSession[];
  bubbles: Partial<Record<Slug, StoredBubble[]>>;
  reports: string[];
};
const storeKey = 'breakdoze-travel-mock-v1';
const bubbleLimit = 5;

class ApiError extends TravelApiError {
  constructor(status: number, code: string, message: string) { super(status, code, message); }
}

function read(): Store {
  const raw = localStorage.getItem(storeKey);
  if (raw) {
    try { return JSON.parse(raw) as Store; } catch { /* Reset malformed preview storage. */ }
  }
  const createdAt = new Date().toISOString();
  return { member: null, sessions: [], reports: [], bubbles: {
    'quy-nhon': [{id: 'beach-note', text: '파도 소리 듣다가 한참 쉬고 가요.', createdAt}],
    'stay-home': [{id: 'room-note', text: '이불 속도 꽤 괜찮은 여행지.', createdAt}],
  }};
}
function write(store: Store) { localStorage.setItem(storeKey, JSON.stringify(store)); }

function destination(slug: string) {
  const found = destinations.find(item => item.slug === slug);
  if (!found) throw new ApiError(404, 'DESTINATION_NOT_FOUND', '여행지를 찾을 수 없어요.');
  return found;
}

function session(store: Store, id: string) {
  const found = store.sessions.find(item => item.sessionId === id);
  if (!found) throw new ApiError(404, 'SESSION_NOT_FOUND', '항공권을 찾을 수 없어요.');
  return found;
}

function accessible(slug: Slug, member: Member | null) {
  return travelPolicy.available.includes(slug) && (!!member || slug === travelPolicy.freeDestination || slug === 'stay-home');
}

function view(bubble: StoredBubble): Bubble {
  return {id: bubble.id, content: bubble.content ?? bubble.text ?? '', createdAt: bubble.createdAt};
}

const demoAccount = {
  async signup({nickname}: {nickname: string}) {
    const name = nickname.trim();
    if (!name || name.length > 24) throw new ApiError(400, 'INVALID_NICKNAME', '닉네임을 1~24자로 입력해 주세요.');
    const store = read();
    if (store.profiles?.some(profile => profile.nickname === name)) {
      throw new ApiError(409, 'NICKNAME_IN_USE', '이미 만든 체험 닉네임이에요. 로그인으로 열어 주세요.');
    }
    store.member = {id: crypto.randomUUID(), nickname: name};
    store.profiles = [...(store.profiles ?? []), store.member];
    write(store);
    return store.member;
  },
  async login({nickname}: {nickname: string}) {
    const store = read();
    const profile = store.profiles?.find(item => item.nickname === nickname.trim()) ??
      (store.member?.nickname === nickname.trim() ? store.member : undefined);
    if (!profile) throw new ApiError(404, 'PROFILE_NOT_FOUND', '이 브라우저에 만든 체험 계정이 없어요.');
    store.member = profile;
    write(store);
    return profile;
  },
};

export const mockApi: TravelApi = {
  mode: 'mock',
  async me() {
    const member = read().member;
    return {authenticated: !!member, member, loginProviders: [], rollSubject: member ? `member:${member.id}` : 'guest'};
  },
  demoAccount,
  async setNickname(nickname) {
    const store = read();
    if (!store.member) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', '로그인이 필요해요.');
    const name = nickname.trim();
    if (!name || codePoints(name) > 20) throw new ApiError(400, 'INVALID_NICKNAME', '닉네임은 1~20자로 입력해 주세요.');
    store.member = {...store.member, nickname: name};
    store.profiles = store.profiles?.map(profile => profile.id === store.member!.id ? store.member! : profile);
    write(store);
    return store.member;
  },
  async logout() { const store = read(); store.member = null; write(store); },
  async withdraw(memberId) {
    const store = read();
    if (!store.member) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', '로그인이 필요해요.');
    if (store.member.id !== memberId) throw new ApiError(409, 'WITHDRAWAL_ACCOUNT_CHANGED', '계정이 바뀌었어요.');
    store.profiles = store.profiles?.filter(profile => profile.id !== store.member!.id);
    store.member = null;
    write(store);
  },
  loginUrl: () => '/',
  async destinations() {
    const member = read().member;
    return destinations.map(item => ({
      slug: item.slug, name: item.name, code: item.code, sceneKey: item.sceneKey,
      type: item.slug === 'stay-home' ? 'STAY_HOME' as const : 'TRAVEL' as const,
      diceFace: diceFace(item.slug),
      accessLevel: item.slug === travelPolicy.freeDestination || item.slug === 'stay-home' ? 'PUBLIC' as const : 'MEMBER' as const,
      accessible: accessible(item.slug, member),
    }));
  },
  /** `testOutcome` is a development preview only: 'beach' is Quy Nhon, 'home' the cancelled flight, a slug that place. */
  async roll({testOutcome}) {
    const store = read();
    const eligible = destinations.filter(item => travelPolicy.available.includes(item.slug) &&
      item.slug !== 'stay-home' && (store.member || item.slug === travelPolicy.freeDestination));
    const cancelled = testOutcome === 'home' || (!testOutcome && Math.random() < travelPolicy.cancellationChance);
    const selected = cancelled ? destination('stay-home') :
      testOutcome === 'beach' ? destination('quy-nhon') : testOutcome ? destination(testOutcome) : eligible[Math.floor(Math.random() * eligible.length)];
    if (!selected) throw new ApiError(503, 'NO_DESTINATION_AVAILABLE', '지금 출발할 수 있는 여행지가 없어요.');
    const result: TravelSession = {
      sessionId: crypto.randomUUID(),
      outcome: cancelled ? 'STAY_HOME' : 'TRAVEL',
      diceFace: cancelled ? null : diceFace(selected.slug),
      destination: {slug: selected.slug, name: selected.name, code: selected.code, sceneKey: selected.sceneKey},
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    store.sessions = [...store.sessions.slice(-29), result];
    write(store);
    return result;
  },
  async session(id) {
    const found = session(read(), id);
    if (found.endedAt) throw new ApiError(410, 'SESSION_ENDED', '이미 끝난 여행이에요.');
    return found;
  },
  async end(id) {
    const store = read();
    const active = session(store, id);
    active.endedAt ??= new Date().toISOString();
    write(store);
    return active;
  },
  /** Newest first, like the server. */
  async bubbles(slug, limit = bubbleLimit) {
    const place = destination(slug).slug;
    const store = read();
    return (store.bubbles[place] ?? []).filter(item => !store.reports.includes(item.id)).slice(-limit).reverse().map(view);
  },
  async postBubble(slug, input) {
    const place = destination(slug).slug;
    const store = read();
    if (!store.member) throw new ApiError(401, 'AUTHENTICATION_REQUIRED', '체험 회원으로 메시지를 남길 수 있어요.');
    const content = input.content.trim();
    if (!content || codePoints(content) > 100) throw new ApiError(400, 'INVALID_BUBBLE_CONTENT', '메시지를 1~100자로 입력해 주세요.');
    const bubble = {id: crypto.randomUUID(), content, createdAt: new Date().toISOString()};
    store.bubbles[place] = [...(store.bubbles[place] ?? []).slice(-bubbleLimit + 1), bubble];
    write(store);
    return {...view(bubble), mine: true};
  },
  async reportBubble(id, input) {
    const store = read();
    const reason = input.reason.trim();
    if (!reason || codePoints(reason) > 500) throw new ApiError(400, 'INVALID_REPORT_REASON', '신고 사유를 1~500자로 입력해 주세요.');
    if (store.reports.includes(id)) throw new ApiError(409, 'ALREADY_REPORTED', '이미 신고한 메시지예요.');
    if (!Object.values(store.bubbles).some(items => items.some(item => item.id === id))) {
      throw new ApiError(404, 'BUBBLE_NOT_FOUND', '메시지를 찾을 수 없어요.');
    }
    store.reports.push(id);
    write(store);
  },
};
