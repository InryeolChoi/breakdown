// Shapes shared by the browser mock and the HTTP client. They follow the V2 API contract
// (`docs/v2/API_CONTRACT.md` in `v2/backend`); the mock imitates the same shapes and codes.

export type Member = {id: string; nickname: string; provider?: string};
export type Me = {authenticated: boolean; member: Member | null; loginProviders: string[]; rollSubject: string};

export type CatalogItem = {
  slug: string;
  name: string;
  code: string;
  sceneKey: string;
  type: 'TRAVEL' | 'STAY_HOME';
  diceFace: number | null;
  /** Who the place is for; `accessible` is whether the current visitor may go. */
  accessLevel: 'PUBLIC' | 'MEMBER';
  accessible: boolean;
};

export type TravelPlace = {slug: string; name: string; code: string; sceneKey: string};
export type TravelSession = {
  sessionId: string;
  outcome: 'TRAVEL' | 'STAY_HOME';
  diceFace: number | null;
  destination: TravelPlace;
  startedAt?: string;
  endedAt: string | null;
};

export type Bubble = {id: string; content: string; createdAt: string; expiresAt?: string; mine?: boolean};

/** A failed API call. `code` is the contract's error code; it is absent for network errors and proxy pages. */
export class TravelApiError extends Error {
  status: number | null;
  code: string | undefined;
  retryAfter: number | undefined;
  constructor(status: number | null, code: string | undefined, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
  /** Network failures, 5xx, 429 and responses without a code: the request may succeed if tried again. */
  get transient() {
    return this.status === null || this.status >= 500 || this.status === 429 || !this.code;
  }
}

export const unstableConnection = '연결이 불안정해요. 잠시 후 다시 시도해 주세요.';

export function apiError(error: unknown): TravelApiError {
  return error instanceof TravelApiError ? error : new TravelApiError(null, undefined, unstableConnection);
}

export type TravelApi = {
  readonly mode: 'mock' | 'http';
  me(): Promise<Me>;
  destinations(): Promise<CatalogItem[]>;
  /** `key` is the Idempotency-Key; `testOutcome` is honoured only by the development mock. */
  roll(input: {key: string; subject?: string; testOutcome?: string}): Promise<TravelSession>;
  session(id: string): Promise<TravelSession>;
  end(id: string): Promise<TravelSession>;
  bubbles(slug: string, limit?: number): Promise<Bubble[]>;
  postBubble(slug: string, input: {content: string}): Promise<Bubble>;
  reportBubble(id: string, input: {reason: string}): Promise<void>;
  setNickname(nickname: string): Promise<Member>;
  logout(): Promise<void>;
  withdraw(memberId: string): Promise<void>;
  /** Where the browser goes to start a social login. */
  loginUrl(provider: string): string;
  /** Development login without a social provider. Undefined in production builds. */
  devLogin?: (input: {subject: string; nickname?: string}) => Promise<{member: Member; newMember: boolean}>;
  /** The mock's nickname-only trial accounts. */
  demoAccount?: {
    signup(input: {nickname: string}): Promise<Member>;
    login(input: {nickname: string}): Promise<Member>;
  };
};

/** Unicode code points, the unit the server counts. */
export function codePoints(text: string) {
  return [...text].length;
}
