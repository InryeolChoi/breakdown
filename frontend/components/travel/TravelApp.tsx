'use client';

import dynamic from 'next/dynamic';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {destinations, diceFace, playableDestination, type Destination, type SceneKey, type Slug} from './catalog';
import {arrivals} from './arrivals';
import {apiError, codePoints, travelApi, unstableConnection, type CatalogItem, type Member, type TravelSession} from './api';
import {startAmbience} from './ambience';
import {type SceneControl} from './scenes/engine';
import {type Spot, type WorldSound} from './scenes/model';
import WorldView from './WorldView';
import TravelBubbles, {TravelDialog} from './TravelBubbles';
import TimingGame from './TimingGame';
import {games} from './games';
import {ageConfirmed, confirmAge} from './age';
import './travel.css';

const PaperPlane = dynamic(() => import('../PaperPlanePrototype'), {
  ssr: false,
  loading: () => <div className="world-status" role="status">메일비행기를 준비하는 중…</div>,
});
const diceGlyphs = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const activeKey = 'breakdoze-current-trip';
const pendingRollKey = 'breakdoze-pending-roll';
const withdrawKey = 'breakdoze-withdraw-intent';
const closedPlace = '이 여행지는 더 이상 열리지 않아요. 공항에서 다시 출발해 주세요.';
const providerLabels: Record<string, string> = {google: 'Google로 계속하기', apple: 'Apple로 계속하기'};
// Until the server answers, the board shows the local catalog with nothing open.
const localCatalog: CatalogItem[] = destinations.map(place => ({
  slug: place.slug, name: place.name, code: place.code, sceneKey: place.sceneKey,
  type: place.slug === 'stay-home' ? 'STAY_HOME' : 'TRAVEL', diceFace: diceFace(place.slug),
  accessLevel: place.slug === 'stay-home' ? 'PUBLIC' : 'MEMBER', accessible: false,
}));

type Stage = 'airport' | 'rolling' | 'ticket' | 'flight' | 'arrived';
type Trip = Omit<TravelSession, 'destination'> & {destination: Destination};
type PendingRoll = {key: string; subject: string};
type Account = 'signup' | 'login' | 'profile' | 'nickname' | 'withdraw' | 'age';

function readTripKey() {
  try { return sessionStorage.getItem(activeKey); } catch { return null; }
}
function clearTripKey() {
  try { sessionStorage.removeItem(activeKey); } catch { /* Nothing to restore from. */ }
}
function storedRoll(): PendingRoll | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(pendingRollKey) ?? 'null');
    if (typeof value?.key === 'string' && typeof value.subject === 'string') return value;
  } catch { /* Retrying in the current page still works without storage. */ }
}

function newKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function TravelApp() {
  const [stage, setStage] = useState<Stage>('airport');
  const [trip, setTrip] = useState<Trip>();
  const [member, setMember] = useState<Member | null>(null);
  const [providers, setProviders] = useState<string[]>([]);
  const [account, setAccount] = useState<Account>();
  const [withdrawTarget, setWithdrawTarget] = useState<Member>();
  const [cafeMenu, setCafeMenu] = useState<{prompt: string; title?: string; items?: {name: string; color: string}[]}>();
  const [board, setBoard] = useState(false);
  const [settings, setSettings] = useState(false);
  const [sound, setSound] = useState(false);
  const [low, setLow] = useState(false);
  const [notice, setNotice] = useState('');
  const [activity, setActivity] = useState<'game' | 'plane'>();
  const [game, setGame] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const [catalog, setCatalog] = useState<readonly CatalogItem[]>(localCatalog);
  // What the notice offers when the trip could not be restored: try again, or log in again.
  const [recovery, setRecovery] = useState<'retry' | 'login' | 'roll'>();
  const [restoreRun, setRestoreRun] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [testOutcome, setTestOutcome] = useState<'beach' | 'home' | Slug>();
  const [ready, setReady] = useState(false);
  // The age answer lives in storage (age.ts); this state only re-renders an open dialog once it is given.
  const [ageOk, setAgeOk] = useState(false);
  const control = useRef<SceneControl | null>(null);
  const readGameTiming = useCallback(() => control.current?.readGameTiming(), []);
  // The roll in progress, if any. Each roll holds its own token, so only that roll can release the lock,
  // and a change of account drops the lock of a roll made for the previous one.
  const rollPending = useRef<object | null>(null);
  // The Idempotency-Key of a roll whose answer never arrived; the next press asks for the same draw.
  const pendingRoll = useRef<PendingRoll | undefined>(undefined);
  const accountGeneration = useRef(0);
  // The screen as last rendered. Logout and withdrawal finish after an await, when the values their
  // handler closed over may be stale: a roll can have started or answered in the meantime.
  const view = useRef({stage, trip});
  view.current = {stage, trip};
  // Who held the trip on screen when it first appeared: a member's trip, or a guest's that a later
  // login in this tab does not change. The member is known before any trip is set (restore, roll).
  const tripOwner = useRef<{id: string; guest: boolean} | undefined>(undefined);
  if (trip && tripOwner.current?.id !== trip.sessionId) tripOwner.current = {id: trip.sessionId, guest: member === null};
  const audio = useRef<ReturnType<typeof startAmbience> | undefined>(undefined);
  const scene: SceneKey = stage === 'arrived' ? trip?.outcome === 'STAY_HOME' ? 'stay-home' : trip?.destination.sceneKey ?? 'quy-nhon' : 'airport';
  // Every place with an explorable world (all but the airport and the cancelled-flight room) shares
  // the exploration controls; its words come from `arrivals`.
  const arrival = arrivals[scene];
  const destinationArrival = trip && trip.outcome !== 'STAY_HOME' ? arrivals[trip.destination.sceneKey] : undefined;

  useEffect(() => {
    let active = true;
    const generation = accountGeneration.current;
    const isCurrent = () => active && generation === accountGeneration.current;
    async function restore() {
      let places: CatalogItem[];
      try {
        // `me` comes first: it issues the guest and CSRF cookies the later requests need.
        const me = await travelApi.me();
        places = await travelApi.destinations();
        if (!isCurrent()) return;
        setMember(me.member);
        setProviders(me.loginProviders);
        setCatalog(places);
        returnFromLogin(me.member);
      } catch (error) {
        if (!isCurrent()) return;
        setNotice(apiError(error).message);
        setRecovery('retry');
        return;
      }
      try { setLow(localStorage.getItem('breakdoze-low') === 'true'); } catch { /* Default graphics. */ }
      const id = readTripKey();
      if (id) await resume(id, places);
      if (isCurrent()) setReady(true);
    }
    async function resume(id: string, places: CatalogItem[]) {
      try {
        const result = await travelApi.session(id);
        if (!isCurrent()) return;
        // The server may still list a place this build has no scene for; reopen only what renders here.
        const destination = playableDestination(result.destination, places);
        if (!result.endedAt && destination) {
          setTrip({...result, destination});
          setStage('arrived');
          return;
        }
        clearTripKey();
        if (!result.endedAt) {
          await travelApi.end(id).catch(() => undefined);
          if (isCurrent()) setNotice(closedPlace);
        }
      } catch (error) {
        if (!isCurrent()) return;
        const failure = apiError(error);
        // Only these answers mean the trip is gone; anything else keeps the key for another try.
        if (failure.code === 'DESTINATION_UNAVAILABLE' || failure.code === 'DESTINATION_FORBIDDEN') {
          clearTripKey();
          await travelApi.end(id).catch(() => undefined);
          if (isCurrent()) setNotice(closedPlace);
        } else if (failure.code === 'SESSION_NOT_FOUND' || failure.code === 'SESSION_ENDED') {
          clearTripKey();
          if (failure.code === 'SESSION_ENDED') setNotice('이미 끝난 여행이에요. 공항에서 다시 출발해 주세요.');
        } else if (failure.code === 'AUTHENTICATION_REQUIRED') {
          setNotice('로그인이 풀렸어요. 다시 로그인하면 여행을 이어갈 수 있어요.');
          setRecovery('login');
        } else {
          setNotice(failure.transient ? unstableConnection : failure.message);
          setRecovery('retry');
        }
      }
    }
    void restore();
    return () => { active = false; };
  }, [restoreRun]);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    const mode = new URLSearchParams(window.location.search).get('previewTrip');
    if (mode === 'beach' || mode === 'home') setTestOutcome(mode);
    else if (destinations.some(place => place.slug === mode && place.slug !== 'stay-home')) setTestOutcome(mode as Slug);
  }, []);

  useEffect(() => {
    if (!sound || activity === 'plane') return;
    if (!audio.current) {
      try { audio.current = startAmbience(scene); }
      catch { setSound(false); }
    }
    return () => { audio.current?.(); audio.current = undefined; };
  }, [sound, scene, activity]);

  useEffect(() => {
    if (stage !== 'flight') return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setStage('arrived'), reduced ? 900 : 2700);
    return () => clearTimeout(timer);
  }, [stage]);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 4700);
    return () => clearTimeout(timer);
  }, [feedback]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => document.documentElement.style.setProperty('--keyboard-offset',
      `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    update(); viewport.addEventListener('resize', update); viewport.addEventListener('scroll', update);
    return () => { viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update); document.documentElement.style.removeProperty('--keyboard-offset'); };
  }, []);

  function toggleSound() {
    if (!sound) {
      try { audio.current = startAmbience(scene); }
      catch { setNotice('이 브라우저에서 환경음을 재생할 수 없어요.'); return; }
    }
    setSound(!sound);
  }
  function toggleGraphics() {
    try { localStorage.setItem('breakdoze-low', String(!low)); }
    catch { /* The setting still applies for the current visit. */ }
    setLow(!low);
  }
  function playWorldSound(kind: WorldSound, position: [number, number, number]) {
    audio.current?.play(kind, position);
  }
  function updateWorldAudio(position: [number, number, number], forward: [number, number, number], depth: number) {
    audio.current?.update(position, forward, depth);
  }

  /** Reads the `login` and `newMember` parameters the server adds when a social login comes back. */
  function returnFromLogin(current: Member | null) {
    const params = new URLSearchParams(window.location.search);
    const login = params.get('login');
    if (!login) return;
    let withdrawing: string | null = null;
    try { withdrawing = sessionStorage.getItem(withdrawKey); sessionStorage.removeItem(withdrawKey); }
    catch { /* No pending withdrawal. */ }
    if (login === 'failed') setNotice('로그인하지 못했어요. 다시 시도해 주세요.');
    else if (login === 'success' && current) {
      if (withdrawing === current.id) {
        setWithdrawTarget(current);
        setAccount('withdraw');
      } else if (withdrawing) {
        setNotice('계정이 바뀌어 이전 탈퇴 요청을 취소했어요.');
      }
      else if (params.get('newMember') === 'true') setAccount('nickname');
    }
    params.delete('login');
    params.delete('newMember');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }
  /** After any change of who is signed in: the catalog's access and the roll's owner change with it. */
  async function refreshAccount() {
    const {failure} = await reloadAccount();
    if (failure) throw failure;
  }
  /** Like refreshAccount, but reports instead of throwing, with the catalog when it arrived. */
  async function reloadAccount(): Promise<{places?: CatalogItem[]; failure?: unknown}> {
    const generation = accountGeneration.current;
    const current = () => generation === accountGeneration.current;
    let failure: unknown;
    let places: CatalogItem[] | undefined;
    try {
      const me = await travelApi.me();
      if (!current()) return {};
      setMember(me.member);
      setProviders(me.loginProviders);
    } catch (error) { failure = error; }
    // Asked even when the account check fails: which places are open must come from the server's
    // current catalog, not from the view the previous account had.
    try {
      places = await travelApi.destinations();
      if (current()) setCatalog(places);
    } catch (error) { failure ??= error; }
    return {places: current() ? places : undefined, failure};
  }
  function closeNotice() {
    setNotice('');
    setRecovery(undefined);
  }
  function retryRestore() {
    closeNotice();
    setRestoreRun(run => run + 1);
  }
  function abandonTrip() {
    clearTripKey();
    closeNotice();
  }

  function savePendingRoll(attempt: PendingRoll | undefined) {
    pendingRoll.current = attempt;
    try {
      if (attempt) sessionStorage.setItem(pendingRollKey, JSON.stringify(attempt));
      else sessionStorage.removeItem(pendingRollKey);
    } catch { /* The ref still covers retries while the page is open. */ }
  }

  async function roll() {
    if (!ready || rollPending.current || stage !== 'airport') return;
    // The first roll in this browser asks the age question; answering it rolls.
    if (!ageConfirmed()) { setAccount('age'); return; }
    const lock = {};
    rollPending.current = lock;
    const generation = accountGeneration.current;
    setRecovery(undefined);
    setStage('rolling');
    control.current?.showDice('rolling');
    setNotice('');
    setFeedback('');
    setBoard(false);
    try {
      const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 200 : 740;
      const me = await travelApi.me();
      if (generation !== accountGeneration.current) return;
      setMember(me.member);
      setProviders(me.loginProviders);
      const previous = pendingRoll.current ?? storedRoll();
      const retried = previous?.subject === me.rollSubject;
      const attempt = retried ? previous : {key: newKey(), subject: me.rollSubject};
      savePendingRoll(attempt);
      const [result] = await Promise.all([
        travelApi.roll({key: attempt.key, subject: attempt.subject, testOutcome}),
        new Promise(resolve => setTimeout(resolve, delay)),
      ]);
      if (generation !== accountGeneration.current) return;
      // A retried key returns the draw the server made then, even if the place has since been closed
      // to this visitor. Ask about the trip as it stands before opening the ticket.
      if (retried && !result.endedAt && result.outcome === 'TRAVEL') {
        try {
          await travelApi.session(result.sessionId);
        } catch (error) {
          if (generation !== accountGeneration.current) return;
          const failure = apiError(error);
          if (failure.transient) throw error;
          savePendingRoll(undefined);
          const closed = failure.code === 'DESTINATION_FORBIDDEN' || failure.code === 'DESTINATION_UNAVAILABLE';
          if (closed) await travelApi.end(result.sessionId).catch(() => undefined);
          if (generation !== accountGeneration.current) return;
          control.current?.showDice(null);
          setNotice(closed ? closedPlace : failure.message);
          setStage('airport');
          return;
        }
        if (generation !== accountGeneration.current) return;
      }
      savePendingRoll(undefined);
      if (result.endedAt) {
        control.current?.showDice(null);
        setNotice('이미 끝난 여행이에요. 공항에서 다시 출발해 주세요.');
        setStage('airport');
        return;
      }
      // The server already applied access rules to the roll; check only that this build can render it.
      const destination = playableDestination(result.destination);
      if (!destination) {
        await travelApi.end(result.sessionId).catch(() => undefined);
        control.current?.showDice(null);
        setNotice('지금은 이 여행지로 출발할 수 없어요. 주사위를 다시 던져 주세요.');
        setStage('airport');
        return;
      }
      control.current?.showDice(result.diceFace);
      setTrip({...result, destination});
      setStage('ticket');
    } catch (error) {
      if (generation !== accountGeneration.current) return;
      const failure = apiError(error);
      // Without an answer the server may already have drawn: keep the key so the next press gets that draw.
      const unanswered = failure.status === null || failure.status >= 500;
      if (!unanswered && failure.status !== 429) savePendingRoll(undefined);
      control.current?.showDice(null);
      setNotice(unanswered ? '연결이 불안정해요. 주사위를 다시 던지면 같은 추첨을 이어서 받아요.' : failure.message);
      // The notice sits over the roll button on small screens, so it carries its own retry.
      if (failure.transient || failure.code === 'ROLL_SUBJECT_CHANGED') setRecovery('roll');
      setStage('airport');
    } finally { if (rollPending.current === lock) rollPending.current = null; }
  }
  function depart() {
    if (!trip) return;
    try { sessionStorage.setItem(activeKey, trip.sessionId); }
    catch { /* Travel can continue without reload recovery. */ }
    setStage('flight');
  }
  async function returnToAirport() {
    if (!trip || leaving) return;
    setLeaving(true);
    setNotice('');
    // Leave even when the server can't record the end. Dropping the key first means a session the
    // server still holds open is not restored on every reload; the server replaces it on the next
    // roll or expires it after 12 hours.
    clearTripKey();
    await travelApi.end(trip.sessionId).catch(() => undefined);
    resetTrip();
  }

  function resetTrip() {
    control.current?.showDice(null);
    setTrip(undefined);
    setFeedback('');
    setCafeMenu(undefined);
    setActivity(undefined);
    setStage('airport');
    setLeaving(false);
  }

  /**
   * After a logout or withdrawal succeeds, before the account check. Answers to requests made for the
   * old account are dropped (`accountGeneration`, the roll lock), and whatever was drawn or opened
   * closes at once: a roll in progress, a ticket, or a trip. A member's trip loses its key now: the
   * guest can neither continue nor end it. A guest's departed trip (opened before a login in this tab)
   * keeps its key for `reopenGuestTrip`, which asks the server. Returns that key.
   */
  function clearMemberView() {
    accountGeneration.current++;
    rollPending.current = null;
    savePendingRoll(undefined);
    setMember(null);
    setWithdrawTarget(undefined);
    setAccount(undefined);
    setSettings(false);
    // Until the guest catalog arrives, open only what the server last called public.
    setCatalog(places => places.map(place => ({...place, accessible: place.accessible && place.accessLevel === 'PUBLIC'})));
    const {stage: shown, trip: drawn} = view.current;
    const guestTrip = drawn !== undefined && tripOwner.current?.id === drawn.sessionId && tripOwner.current.guest;
    const departed = guestTrip && (shown === 'flight' || shown === 'arrived') ? readTripKey() : null;
    if (shown !== 'airport' || drawn) {
      if (!departed) clearTripKey();
      resetTrip();
    }
    return departed;
  }
  /**
   * Reopens a trip closed by clearMemberView only if the server lets the signed-out visitor continue
   * it: a guest trip to a place the guest catalog still opens. A member's trip (401), a closed place,
   * or an ended or unknown trip drops the key. When the server cannot be asked, the scene stays closed
   * and the key stays for the next restore.
   */
  async function reopenGuestTrip(id: string | null, places: readonly CatalogItem[] | undefined) {
    if (!id) return;
    const generation = accountGeneration.current;
    const untouched = () => generation === accountGeneration.current && readTripKey() === id &&
      view.current.stage === 'airport' && !view.current.trip;
    try {
      const result = await travelApi.session(id);
      if (!untouched()) return;
      const destination = places && !result.endedAt ? playableDestination(result.destination, places) : undefined;
      if (destination) {
        setTrip({...result, destination});
        setStage('arrived');
      } else if (places) {
        clearTripKey();
      }
    } catch (error) {
      if (!untouched()) return;
      const failure = apiError(error);
      if (failure.transient) return;
      clearTripKey();
      if (failure.code === 'DESTINATION_FORBIDDEN' || failure.code === 'DESTINATION_UNAVAILABLE') {
        await travelApi.end(id).catch(() => undefined);
      }
    }
  }
  /** After a logout or withdrawal succeeds. */
  async function leaveAccount(notice?: string) {
    const departed = clearMemberView();
    if (notice) setNotice(notice);
    const {places, failure} = await reloadAccount();
    if (failure && !notice) setNotice(apiError(failure).message);
    await reopenGuestTrip(departed, places);
  }

  function action(spot: Spot) {
    if (spot.id === 'roll') { void roll(); return; }
    if (spot.action === 'npc') {
      setFeedback('');
      return;
    }
    if (spot.action === 'cafe') {
      setFeedback('');
      setCafeMenu(spot.menu ? {prompt: spot.menu.prompt, title: spot.menu.title, items: spot.menu.items} : {prompt: spot.feedback ?? '어떤 음료를 드릴까요?'});
      return;
    }
    const round = spot.id === 'skip' ? 'stone' : spot.action === 'game' ? spot.game : undefined;
    if (round && games[round]) { control.current?.setGame(true, spot); setGame(round); setActivity('game'); }
    else if (spot.id === 'plane') setActivity('plane');
    else setFeedback(spot.feedback ?? (spot.action === 'splash' ? '시원한 물을 튀겨봐요.' : spot.feedback ?? (spot.id === 'blanket' ? '이불 속에서 잠깐 쉬어요.' : '이대로 잠시 쉬어도 좋아요.')));
  }

  function closeStone() {
    control.current?.setGame(false);
    setActivity(undefined);
    setGame(undefined);
  }

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activity === 'game' && !(event.target instanceof HTMLElement && event.target.closest('dialog'))) closeStone();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [activity]);

  if (activity === 'plane') return <PaperPlane onExit={() => setActivity(undefined)}/>;
  const beach = !!arrival;
  const arrived = stage === 'arrived';
  const cancelled = trip?.outcome === 'STAY_HOME';
  return <main className="travel-app" data-place={scene} data-explore={beach || undefined} data-playing={activity === 'game'}>
    <WorldView key={scene} scene={scene} low={low} control={control} onAction={action}
      onSound={playWorldSound} onAudioFrame={updateWorldAudio}/>
    <div className="travel-shade" aria-hidden="true"/>
    {beach ? <nav className="coast-controls" aria-label="여행 설정">
      <button className="travel-control coast-return" disabled={leaving} onClick={returnToAirport}>‹ 공항으로 돌아가기</button>
      <div>
        <button className="travel-control" aria-pressed={sound} onClick={toggleSound}>{sound ? '소리 끄기' : '소리 켜기'}</button>
        <button className="travel-control" onClick={() => setSettings(true)}>설정</button>
      </div>
    </nav> : <header className="travel-header">
      <div className="travel-brand"><span aria-hidden="true">✈</span><div><strong>Breakdoze</strong><small>히든라운지</small></div></div>
      <nav aria-label="여행 설정">
        <button className="travel-control sound-control" aria-pressed={sound} onClick={toggleSound}>{sound ? '소리 끄기' : '소리 켜기'}</button>
        <button className="travel-control" onClick={() => setSettings(true)}>설정</button>
        {member ? <button className="travel-control" onClick={() => setAccount('profile')}>{member.nickname}</button> :
          <><button className="travel-control" onClick={() => setAccount('login')}>로그인</button>
            {travelApi.demoAccount && <button className="travel-control signup-control" onClick={() => setAccount('signup')}>회원가입</button>}</>}
      </nav>
    </header>}

    {!arrived && <section className="airport-intro" aria-label="히든라운지 국제공항">
      <p className="airport-location">히든라운지 국제공항</p>
      <h1>자, 떠납시다!</h1>
      <p className="airport-description">주사위 한 번, 오늘의 짧은 여행.</p>
      <p className="airport-about">주사위로 여행지를 뽑아 3D로 둘러보고, 그곳에 하루 동안 떠 있는 짧은 글을 남기는 쉼터예요.</p>
      <nav className="airport-legal" aria-label="약관과 정책"><a href="/terms">이용약관</a><a href="/privacy">개인정보 처리방침</a></nav>
    </section>}

    {!arrived && <aside className="airport-board" data-open={board}>
      <button className="travel-control mobile-board" aria-expanded={board} onClick={() => setBoard(value => !value)}>출국 전광판 {board ? '닫기' : '보기'}</button>
      <div className="board-content">
        <h2><span aria-hidden="true">↗</span> 출국 전광판 <small>Departures</small></h2>
        <ol>{catalog.flatMap(item => {
          const place = item.type === 'TRAVEL' ? playableDestination(item) : undefined;
          return place ? [{place, item}] : [];
        }).map(({place, item}) => {
          const face = item.diceFace ?? diceFace(place.slug);
          return <li key={place.slug} data-ready={item.accessible}>
            <span>{face ? diceGlyphs[face - 1] : ''}</span><strong>{place.name}</strong>
            <small>{item.accessible ? '탑승 가능' : member ? '준비 중' : '회원 전용'}</small>
          </li>;
        })}</ol>
        {stage === 'ticket' && cancelled && <p className="board-cancelled">오늘의 항공편 결항</p>}
      </div>
    </aside>}

    {!arrived && <div className="airport-cta">
      <button disabled={stage !== 'airport' || !ready} className="travel-primary boarding-button" onClick={roll}>
        <span aria-hidden="true" className={stage === 'rolling' ? 'rolling' : ''}>⚄</span>
        {stage === 'rolling' ? '여행지 뽑는 중…' : '주사위 던지기'}
      </button>
      <small>항공권 없이 여기서 바로 출발할 수 있어요.</small>
    </div>}

    {arrival && <div className="coast-arrival">
      <p>{arrival.region}</p>
      <h1>{arrival.title}</h1>
      <small>{arrival.welcome}</small>
    </div>}
    {beach && <p className="coast-key-help">WASD 이동 · Shift 달리기 · Space 점프 · E 행동 · Q 보조</p>}
    {arrived && !beach && <section className="destination-heading">
      <div><p>{trip?.destination.code} <span>도착</span></p><h1>내 방에 콕!</h1>
        <small>창밖에 조용히 비가 내려요.</small></div>
      <button className="travel-control" disabled={leaving} onClick={returnToAirport}>↶ 공항으로 돌아가기</button>
    </section>}

    {arrived && trip && <>
      {!beach && <div className="activity-dock" aria-label="여행지에서 할 수 있는 일">
        {[['bed', '침대에 눕기'], ['window', '창밖 바라보기'], ['blanket', '이불 뒤집어쓰기'], ['plane', '종이비행기']]
          .map(([id, label]) => <button className="travel-control" key={id} onClick={() => control.current?.visit(id)}>{label}</button>)}
      </div>}
      <TravelBubbles key={`${scene}:${member?.id ?? 'guest'}`} slug={trip.destination.slug} member={!!member} onJoin={() => setAccount(travelApi.demoAccount ? 'signup' : 'login')}
        onBubble={text => control.current?.blowBubble(text)} onGuestBubble={text => control.current?.showBubble(text)} spatial={beach}/>
    </>}

    {!beach && <div className="travel-help"><span><span className="desktop-help">바닥 클릭 · WASD / ↑↓←→ 이동</span><span className="touch-help">바닥 터치로 이동</span></span><span>드래그로 시점 돌리기</span></div>}
    {feedback && !activity && <div className="feedback travel-notice" role="status">{feedback}</div>}
    {notice && <div className="feedback travel-notice error" role="alert">{notice}
      {recovery === 'retry' && <> <button className="travel-control" onClick={retryRestore}>다시 시도</button></>}
      {recovery === 'roll' && <> <button className="travel-control" onClick={() => { closeNotice(); void roll(); }}>다시 던지기</button></>}
      {recovery === 'login' && <> <button className="travel-control" onClick={() => setAccount('login')}>로그인</button>
        <button className="travel-control" onClick={abandonTrip}>공항으로</button></>}
      {' '}<button className="travel-control" onClick={closeNotice}>닫기</button></div>}
    {activity === 'game' && game && games[game] && <TimingGame key={game} round={games[game]} readTiming={game === 'photo' ? readGameTiming : undefined} onAct={score => control.current?.throwStone(score)} onClose={closeStone}/>}

    {stage === 'ticket' && trip && <TravelDialog title={cancelled ? '항공편 결항' : '탑승권 발급 완료'} onClose={() => void returnToAirport()}>
      <div className="travel-ticket" data-cancelled={cancelled}>
        <div className="ticket-top"><span>Breakdoze</span><span>{cancelled ? '결항' : 'Boarding pass'}</span></div>
        <div className="ticket-body"><span>{cancelled ? '오늘의 항공편은 결항되었습니다.' : `주사위 ${trip.diceFace} · ${trip.destination.code}`}</span>
          <strong>{cancelled ? '꽝! 방콕' : trip.destination.name}</strong>
          <p>{cancelled ? '태국 방콕 대신, 내 방에 콕!' : destinationArrival?.ticket ?? arrivals['quy-nhon']!.ticket}</p>
        </div>
        <div className="ticket-stub"><span>{trip.sessionId.slice(0, 8).toUpperCase()}</span><button className="travel-primary" onClick={depart}>{cancelled ? '내 방으로' : '출발하기'}</button></div>
      </div>
    </TravelDialog>}

    {stage === 'flight' && <div className="travel-flight" data-cancelled={cancelled}>
      <span className="flight-icon" aria-hidden="true">{cancelled ? '⌂' : '✈'}</span>
      <p>{cancelled ? '집으로 돌아가는 중' : destinationArrival?.flight ?? arrivals['quy-nhon']!.flight}</p>
      <button className="travel-control" onClick={() => setStage('arrived')}>연출 건너뛰기</button>
    </div>}

    {cafeMenu && <TravelDialog title={cafeMenu.title ?? arrival?.cafe ?? '해변 카페'} onClose={() => setCafeMenu(undefined)}>
      <div className="travel-form cafe-menu">
        <p>{cafeMenu.prompt}</p>
        {(cafeMenu.items ?? [
          {name: '망고 주스', color: '#f1a53e'},
          {name: '코코넛 워터', color: '#c2dfae'},
          {name: '아이스 연꽃차', color: '#c48c56'},
        ]).map(drink => <button key={drink.name} className="travel-control" onClick={() => {
          setCafeMenu(undefined);
          if (!control.current?.serveDrink(drink.color, () => setFeedback(`${drink.name}를 받아 한 모금 마셨어요.`)))
            setFeedback('창가 쪽으로 한 걸음 다가가 주문해 보세요.');
        }}>{drink.name}</button>)}
      </div>
    </TravelDialog>}

    {settings && <TravelDialog title="여행 설정" onClose={() => setSettings(false)}>
      <div className="travel-settings">
        <label><input type="checkbox" checked={sound} onChange={toggleSound}/> 환경음</label>
        <label><input type="checkbox" checked={low} onChange={toggleGraphics}/> 저사양 그래픽</label>
        <p>PC: WASD 이동, Space 점프, E 행동, Q 보조 행동, 마우스 드래그와 휠로 시점을 조절해요. 바닥 클릭 이동도 돼요.</p>
        {beach && <>
          <p>휴대폰: 왼쪽 조이스틱으로 걷고 오른쪽 화면을 드래그해 둘러봐요. 점프와 행동 버튼은 오른쪽 아래에 있어요. 두 손가락으로 확대할 수 있어요.</p>
          {scene === 'quy-nhon' && <p><a href="/travel/quy-nhon/SOURCES.md" target="_blank" rel="noreferrer">파도와 바람 녹음 출처</a></p>}
          <div className="travel-button-row">
            <button className="travel-control" onClick={() => { setSettings(false); setAccount(member ? 'profile' : 'login'); }}>
              {member ? (travelApi.demoAccount ? '체험 계정' : '내 계정') : '로그인'}
            </button>
          </div>
        </>}
      </div>
    </TravelDialog>}

    {account && <TravelDialog title={accountTitle(account)} onClose={() => setAccount(undefined)}>
      {account === 'profile' && member ? <div className="travel-form"><p>{member.nickname} 님, 여행 중이에요.</p>
        <button className="travel-control" onClick={() => setAccount('nickname')}>닉네임 바꾸기</button>
        <button className="travel-primary" onClick={async () => {
          try { await travelApi.logout(); }
          catch (error) { setNotice(apiError(error).message); return; }
          await leaveAccount();
        }}>로그아웃</button>
        <button className="travel-control" onClick={() => { setWithdrawTarget(member); setAccount('withdraw'); }}>회원 탈퇴</button></div> :
      account === 'nickname' && member ? <NicknameForm current={member.nickname} onDone={next => { setMember(next); setAccount(undefined); }}/> :
      account === 'withdraw' && withdrawTarget ? <WithdrawForm member={withdrawTarget} providers={providers}
        onMismatch={() => {
          setWithdrawTarget(undefined);
          setAccount(undefined);
          setNotice('계정이 바뀌어 이전 탈퇴 요청을 취소했어요.');
          void refreshAccount().catch(() => undefined);
        }} onDone={() => leaveAccount('탈퇴했어요. 남긴 비눗방울과 여행 기록을 지웠어요.')}/> :
      account === 'age' ? <AgeCheck onConfirm={() => { confirmAge(); setAgeOk(true); setAccount(undefined); void roll(); }}/> :
      (account === 'signup' || account === 'login') && !(ageOk || ageConfirmed()) ?
        <AgeCheck onConfirm={() => { confirmAge(); setAgeOk(true); }}/> :
      (account === 'signup' || account === 'login') && travelApi.demoAccount ?
        <AccountForm mode={account} onDone={async () => { setAccount(undefined); await refreshAccount().catch(() => undefined); }}/> :
      account === 'login' ? <LoginOptions providers={providers} onDone={async newMember => {
        await refreshAccount().catch(() => undefined);
        setAccount(newMember ? 'nickname' : undefined);
        // Logged back in after the trip could not be reopened: try to reopen it now.
        if (recovery === 'login') retryRestore();
      }}/> : null}
    </TravelDialog>}
  </main>;
}

function accountTitle(account: Account) {
  const demo = !!travelApi.demoAccount;
  if (account === 'age' || ((account === 'signup' || account === 'login') && !ageConfirmed())) return '이용 연령 확인';
  return account === 'profile' ? (demo ? '체험 계정' : '내 계정') : account === 'nickname' ? '닉네임 설정' :
    account === 'withdraw' ? '회원 탈퇴' : account === 'signup' ? '회원가입 체험' : demo ? '로그인 체험' : '로그인';
}

/** The mock's nickname-only trial accounts. */
function AccountForm({mode, onDone}: {mode: 'login' | 'signup'; onDone: (member: Member) => void}) {
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { onDone(await travelApi.demoAccount![mode]({nickname})); }
    catch (failure) { setError(apiError(failure).message); }
  }
  return <form className="travel-form" onSubmit={submit}>
    <p>{mode === 'login' ? '이 브라우저에서 만든 체험 닉네임을 입력해 주세요.' : '닉네임으로 체험 계정을 열면 여행지에 비눗방울을 남길 수 있어요.'}</p>
    <label htmlFor="travel-nickname">닉네임</label>
    <input id="travel-nickname" autoFocus maxLength={24} required value={nickname} onChange={event => setNickname(event.target.value)}/>
    {error && <p role="alert">{error}</p>}
    <button className="travel-primary" disabled={!nickname.trim()}>{mode === 'login' ? '체험 로그인' : '체험 회원으로 시작'}</button>
    <LegalNote/>
  </form>;
}

/** Links to the terms and the privacy policy; they open in a new tab so the trip on screen stays. */
function LegalNote({prefix = '계속하면'}: {prefix?: string}) {
  return <p className="legal-note">{prefix} <a href="/terms" target="_blank" rel="noopener">이용약관</a>에 동의하고{' '}
    <a href="/privacy" target="_blank" rel="noopener">개인정보 처리방침</a>을 확인한 것으로 봅니다.</p>;
}

/** The one-time self-declaration that the user is 14 or older (terms article 4). */
function AgeCheck({onConfirm}: {onConfirm: () => void}) {
  const [under, setUnder] = useState(false);
  return <div className="travel-form">
    <p>히든라운지는 만 14세 이상만 이용할 수 있어요.</p>
    {under ? <p role="alert">만 14세 미만은 이용할 수 없어요.</p> : <>
      <button className="travel-primary" onClick={onConfirm}>만 14세 이상이에요</button>
      <button className="travel-control" onClick={() => setUnder(true)}>만 14세 미만이에요</button></>}
    <LegalNote prefix="만 14세 이상을 선택하면"/>
  </div>;
}

/** Social login buttons for the providers the server has configured, and the development login when built in. */
function LoginOptions({providers, onDone}: {providers: string[]; onDone: (newMember: boolean) => void}) {
  const [subject, setSubject] = useState('');
  const [error, setError] = useState('');
  async function devLogin(event: FormEvent) {
    event.preventDefault();
    try { onDone((await travelApi.devLogin!({subject: subject.trim()})).newMember); }
    catch (failure) { setError(apiError(failure).message); }
  }
  return <div className="travel-form">
    <p>로그인하면 회원 여행지에 가고 여행지에 비눗방울을 남길 수 있어요.</p>
    {providers.map(provider => <button key={provider} className="travel-primary" onClick={() => { window.location.href = travelApi.loginUrl(provider); }}>
      {providerLabels[provider] ?? `${provider}로 계속하기`}
    </button>)}
    {providers.length === 0 && !travelApi.devLogin && <p role="status">지금은 로그인할 수 없어요. 잠시 후 다시 시도해 주세요.</p>}
    {travelApi.devLogin && <form onSubmit={devLogin}>
      <label htmlFor="dev-login-subject">개발용 로그인 ID</label>
      <input id="dev-login-subject" required maxLength={100} value={subject} onChange={event => setSubject(event.target.value)}/>
      <button className="travel-control" disabled={!subject.trim()}>개발용 로그인</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    <LegalNote/>
  </div>;
}

function NicknameForm({current, onDone}: {current: string; onDone: (member: Member) => void}) {
  const [nickname, setNickname] = useState(current);
  const [error, setError] = useState('');
  const length = codePoints(nickname.trim());
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { onDone(await travelApi.setNickname(nickname.trim())); }
    catch (failure) { setError(apiError(failure).message); }
  }
  return <form className="travel-form" onSubmit={submit}>
    <p>여행에서 부를 이름을 정해 주세요. 다른 사람에게는 보이지 않아요.</p>
    <label htmlFor="travel-nickname">닉네임</label>
    <input id="travel-nickname" autoFocus required value={nickname} onChange={event => setNickname(event.target.value)}/>
    <small>{length}/20</small>
    {error && <p role="alert">{error}</p>}
    <button className="travel-primary" disabled={length < 1 || length > 20}>저장</button>
  </form>;
}

/** Withdrawal needs a login from the last 10 minutes; otherwise the server asks for a fresh social login first. */
function WithdrawForm({member, providers, onDone, onMismatch}: {member: Member; providers: string[]; onDone: () => void; onMismatch: () => void}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function withdraw() {
    setPending(true);
    try {
      await travelApi.withdraw(member.id);
      onDone();
    } catch (failure) {
      const reason = apiError(failure);
      if (reason.code === 'WITHDRAWAL_ACCOUNT_CHANGED') {
        onMismatch();
        return;
      }
      const provider = member.provider?.toLowerCase();
      if (reason.code === 'REAUTHENTICATION_REQUIRED' && provider && providers.includes(provider)) {
        try { sessionStorage.setItem(withdrawKey, member.id); } catch { /* The user can start again after login. */ }
        window.location.href = travelApi.loginUrl(provider);
        return;
      }
      setError(reason.code === 'REAUTHENTICATION_REQUIRED' ? '안전을 위해 로그아웃한 뒤 다시 로그인해서 탈퇴해 주세요.' : reason.message);
      setPending(false);
    }
  }
  return <div className="travel-form">
    <p>삭제 대상 계정: <strong>{member.nickname}</strong>{member.provider && ` (${member.provider})`}</p>
    <p>탈퇴하면 계정과 남긴 비눗방울, 회원 여행 기록이 지워져요. 되돌릴 수 없어요.</p>
    {error && <p role="alert">{error}</p>}
    <button className="travel-primary" disabled={pending} onClick={withdraw}>탈퇴하기</button>
  </div>;
}
