'use client';

import dynamic from 'next/dynamic';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {destinations, diceFace, playableDestination, travelPolicy, type SceneKey, type Slug} from './catalog';
import {arrivals} from './arrivals';
import {travelApi, type Member, type TravelSession} from './mock-api';
import {startAmbience} from './ambience';
import {type SceneControl} from './scenes/engine';
import {type Spot, type WorldSound} from './scenes/model';
import WorldView from './WorldView';
import TravelBubbles, {TravelDialog} from './TravelBubbles';
import TimingGame from './TimingGame';
import {games} from './games';
import './travel.css';

const PaperPlane = dynamic(() => import('../PaperPlanePrototype'), {
  ssr: false,
  loading: () => <div className="world-status" role="status">메일비행기를 준비하는 중…</div>,
});
const diceGlyphs = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const activeKey = 'breakdoze-current-trip';

type Stage = 'airport' | 'rolling' | 'ticket' | 'flight' | 'arrived';

export default function TravelApp() {
  const [stage, setStage] = useState<Stage>('airport');
  const [trip, setTrip] = useState<TravelSession>();
  const [member, setMember] = useState<Member | null>(null);
  const [account, setAccount] = useState<'signup' | 'login' | 'profile'>();
  const [cafeMenu, setCafeMenu] = useState<{prompt: string; title?: string; items?: {name: string; color: string}[]}>();
  const [board, setBoard] = useState(false);
  const [settings, setSettings] = useState(false);
  const [sound, setSound] = useState(false);
  const [low, setLow] = useState(false);
  const [notice, setNotice] = useState('');
  const [activity, setActivity] = useState<'game' | 'plane'>();
  const [game, setGame] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const [catalog, setCatalog] = useState<readonly (typeof destinations)[number][]>(destinations);
  const [feedback, setFeedback] = useState('');
  const [testOutcome, setTestOutcome] = useState<'beach' | 'home' | Slug>();
  const [ready, setReady] = useState(false);
  const control = useRef<SceneControl | null>(null);
  const readGameTiming = useCallback(() => control.current?.readGameTiming(), []);
  const rollPending = useRef(false);
  const audio = useRef<ReturnType<typeof startAmbience> | undefined>(undefined);
  const scene: SceneKey = stage === 'arrived' ? trip?.outcome === 'STAY_HOME' ? 'stay-home' : trip?.destination.sceneKey ?? 'quy-nhon' : 'airport';
  // Every place with an explorable world (all but the airport and the cancelled-flight room) shares
  // the exploration controls; its words come from `arrivals`.
  const arrival = arrivals[scene];
  const destinationArrival = trip && trip.outcome !== 'STAY_HOME' ? arrivals[trip.destination.sceneKey] : undefined;

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const [me, places] = await Promise.all([travelApi.me(), travelApi.destinations()]);
        if (!active) return;
        setMember(me);
        setCatalog(places);
        setLow(localStorage.getItem('breakdoze-low') === 'true');
        const id = sessionStorage.getItem(activeKey);
        if (id) {
          const result = await travelApi.session(id).catch(() => undefined);
          if (!active) return;
          // The server may still list a place this build has no scene for; reopen only what renders here.
          const destination = playableDestination(result?.destination, places);
          if (result && !result.endedAt && destination) {
            setTrip({...result, destination});
            setStage('arrived');
          } else {
            sessionStorage.removeItem(activeKey);
            if (result && !result.endedAt) {
              // The key is already gone, so a failed end can't bring this trip back on the next reload.
              await travelApi.end(id).catch(() => undefined);
              if (active) setNotice('이 여행지는 더 이상 열리지 않아요. 공항에서 다시 출발해 주세요.');
            }
          }
        }
      } catch { if (active) setNotice('브라우저 저장소를 열 수 없어요.'); }
      finally { if (active) setReady(true); }
    }
    if (process.env.NODE_ENV === 'development') {
      const mode = new URLSearchParams(window.location.search).get('previewTrip');
      if (mode === 'beach' || mode === 'home') setTestOutcome(mode);
      else if (destinations.some(place => place.slug === mode && place.slug !== 'stay-home')) setTestOutcome(mode as Slug);
    }
    void restore();
    return () => { active = false; };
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

  async function roll() {
    if (!ready || rollPending.current || stage !== 'airport') return;
    rollPending.current = true;
    setStage('rolling');
    control.current?.showDice('rolling');
    setNotice('');
    setFeedback('');
    setBoard(false);
    try {
      const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 200 : 740;
      const [result] = await Promise.all([travelApi.roll({testOutcome}), new Promise(resolve => setTimeout(resolve, delay))]);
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
      control.current?.showDice(null);
      setNotice((error as Error).message);
      setStage('airport');
    } finally { rollPending.current = false; }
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
    // server still holds open is not restored on every reload; the server counts it as unfinished.
    try { sessionStorage.removeItem(activeKey); } catch { /* Nothing to restore from. */ }
    await travelApi.end(trip.sessionId).catch(() => undefined);
    control.current?.showDice(null);
    setTrip(undefined);
    setFeedback('');
    setCafeMenu(undefined);
    setActivity(undefined);
    setStage('airport');
    setLeaving(false);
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
            <button className="travel-control signup-control" onClick={() => setAccount('signup')}>회원가입</button></>}
      </nav>
    </header>}

    {!arrived && <section className="airport-intro" aria-label="히든라운지 국제공항">
      <p className="airport-location">히든라운지 국제공항</p>
      <h1>자, 떠납시다!</h1>
      <p className="airport-description">주사위 한 번, 오늘의 짧은 여행.</p>
    </section>}

    {!arrived && <aside className="airport-board" data-open={board}>
      <button className="travel-control mobile-board" aria-expanded={board} onClick={() => setBoard(value => !value)}>출국 전광판 {board ? '닫기' : '보기'}</button>
      <div className="board-content">
        <h2><span aria-hidden="true">↗</span> 출국 전광판 <small>Departures</small></h2>
        <ol>{catalog.flatMap(item => {
          const place = playableDestination(item);
          return place && place.slug !== 'stay-home' ? [place] : [];
        }).map(place => {
          const available = travelPolicy.available.includes(place.slug) && (member || place.slug === travelPolicy.freeDestination);
          return <li key={place.slug} data-ready={available}>
            <span>{diceGlyphs[diceFace(place.slug)! - 1]}</span><strong>{place.name}</strong><small>{available ? '탑승 가능' : '준비 중'}</small>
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
      <TravelBubbles key={scene} slug={trip.destination.slug} member={!!member} onJoin={() => setAccount('signup')}
        onBubble={text => control.current?.blowBubble(text)} onGuestBubble={text => control.current?.showBubble(text)} spatial={beach}/>
    </>}

    {!beach && <div className="travel-help"><span><span className="desktop-help">바닥 클릭 · WASD / ↑↓←→ 이동</span><span className="touch-help">바닥 터치로 이동</span></span><span>드래그로 시점 돌리기</span></div>}
    {feedback && !activity && <div className="feedback travel-notice" role="status">{feedback}</div>}
    {notice && <div className="feedback travel-notice error" role="alert">{notice} <button className="travel-control" onClick={() => setNotice('')}>닫기</button></div>}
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
              {member ? '체험 계정' : '로그인'}
            </button>
          </div>
        </>}
      </div>
    </TravelDialog>}

    {account && <TravelDialog title={account === 'profile' ? '체험 계정' : account === 'signup' ? '회원가입 체험' : '로그인 체험'} onClose={() => setAccount(undefined)}>
      {account === 'profile' ? <div className="travel-form"><p>{member?.nickname} 님, 여행 중이에요.</p>
        <button className="travel-primary" onClick={async () => {
          try { await travelApi.logout(); setMember(null); setAccount(undefined); }
          catch (error) { setNotice((error as Error).message); }
        }}>로그아웃</button></div> :
        <AccountForm mode={account} onDone={me => { setMember(me); setAccount(undefined); }}/>}
    </TravelDialog>}
  </main>;
}

function AccountForm({mode, onDone}: {mode: 'login' | 'signup'; onDone: (member: Member) => void}) {
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { onDone(await travelApi[mode]({nickname})); }
    catch (failure) { setError((failure as Error).message); }
  }
  return <form className="travel-form" onSubmit={submit}>
    <p>{mode === 'login' ? '이 브라우저에서 만든 체험 닉네임을 입력해 주세요.' : '닉네임으로 체험 계정을 열면 여행지에 비눗방울을 남길 수 있어요.'}</p>
    <label htmlFor="travel-nickname">닉네임</label>
    <input id="travel-nickname" autoFocus maxLength={24} required value={nickname} onChange={event => setNickname(event.target.value)}/>
    {error && <p role="alert">{error}</p>}
    <button className="travel-primary" disabled={!nickname.trim()}>{mode === 'login' ? '체험 로그인' : '체험 회원으로 시작'}</button>
  </form>;
}
