import { destinations, travelPolicy, type Destination, type Slug } from './catalog';

export type Member = {id: string; nickname: string};
export type TravelSession = {
  sessionId: string;
  outcome: 'TRAVEL' | 'STAY_HOME';
  diceFace: number | null;
  destination: Destination;
  endedAt: string | null;
};
export type Bubble = {id: string; text: string; createdAt: string};
type Store = {
  member: Member | null;
  profiles?: Member[];
  sessions: TravelSession[];
  bubbles: Partial<Record<Slug, Bubble[]>>;
  reports: string[];
};
const storeKey = 'breakdoze-travel-mock-v1';
const bubbleLimit = 5;

class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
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

function destination(slug: Slug) {
  const found = destinations.find(item => item.slug === slug);
  if (!found) throw new ApiError(404, 'DESTINATION_NOT_FOUND', '여행지를 찾을 수 없어요.');
  return found;
}

function session(store: Store, id: string) {
  const found = store.sessions.find(item => item.sessionId === id);
  if (!found) throw new ApiError(404, 'SESSION_NOT_FOUND', '항공권을 찾을 수 없어요.');
  return found;
}

// Local simulation of the API operations. It never sends credentials to Spring.
export const travelApi = {
  async me() { return read().member; },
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
  async logout() { const store = read(); store.member = null; write(store); },
  async destinations() { return destinations; },
  async destination(slug: Slug) { return destination(slug); },
  /** `testOutcome` is a development preview only: 'beach' is Quy Nhon, 'home' the cancelled flight, a slug that place. */
  async roll({testOutcome}: {testOutcome?: 'beach' | 'home' | Slug} = {}): Promise<TravelSession> {
    const store = read();
    const eligible = destinations.filter(item => travelPolicy.available.includes(item.slug) &&
      item.slug !== 'stay-home' && (store.member || item.slug === travelPolicy.freeDestination));
    const cancelled = testOutcome === 'home' || (!testOutcome && Math.random() < travelPolicy.cancellationChance);
    const selected = cancelled ? destination('stay-home') :
      testOutcome === 'beach' ? destination('quy-nhon') : testOutcome ? destination(testOutcome) : eligible[Math.floor(Math.random() * eligible.length)];
    if (!selected) throw new ApiError(409, 'NO_DESTINATION', '지금 출발할 수 있는 여행지가 없어요.');
    const result: TravelSession = {
      sessionId: crypto.randomUUID(),
      outcome: cancelled ? 'STAY_HOME' : 'TRAVEL',
      diceFace: cancelled ? null : destinations.indexOf(selected) + 1,
      destination: selected,
      endedAt: null,
    };
    store.sessions = [...store.sessions.slice(-29), result];
    write(store);
    return result;
  },
  async session(id: string) { return session(read(), id); },
  async end(id: string) {
    const store = read();
    const active = session(store, id);
    active.endedAt ??= new Date().toISOString();
    write(store);
    return active;
  },
  async bubbles(slug: Slug) {
    destination(slug);
    const store = read();
    return (store.bubbles[slug] ?? []).filter(item => !store.reports.includes(item.id)).slice(-bubbleLimit);
  },
  async postBubble(slug: Slug, input: {text: string}) {
    destination(slug);
    const store = read();
    if (!store.member) throw new ApiError(401, 'MEMBER_REQUIRED', '체험 회원으로 메시지를 남길 수 있어요.');
    const text = input.text.trim();
    if (!text || text.length > 100) throw new ApiError(400, 'INVALID_MESSAGE', '메시지를 1~100자로 입력해 주세요.');
    const bubble = {id: crypto.randomUUID(), text, createdAt: new Date().toISOString()};
    store.bubbles[slug] = [...(store.bubbles[slug] ?? []).slice(-bubbleLimit + 1), bubble];
    write(store);
    return bubble;
  },
  async reportBubble(id: string, input: {reason: string}) {
    const store = read();
    const reason = input.reason.trim();
    if (!reason || reason.length > 500) throw new ApiError(400, 'INVALID_REASON', '신고 사유를 1~500자로 입력해 주세요.');
    if (store.reports.includes(id)) throw new ApiError(409, 'ALREADY_REPORTED', '이미 신고한 메시지예요.');
    if (!Object.values(store.bubbles).some(items => items.some(item => item.id === id))) {
      throw new ApiError(404, 'BUBBLE_NOT_FOUND', '메시지를 찾을 수 없어요.');
    }
    store.reports.push(id);
    write(store);
  },
};
