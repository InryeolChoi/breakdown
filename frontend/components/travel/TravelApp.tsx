'use client';

import dynamic from 'next/dynamic';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {destinations, travelPolicy, type SceneKey} from './catalog';
import {travelApi, type Member, type TravelSession} from './mock-api';
import {startAmbience} from './ambience';
import {type SceneControl} from './scenes/engine';
import {type Spot} from './scenes/model';
import WorldView from './WorldView';
import TravelBubbles, {TravelDialog} from './TravelBubbles';
import StoneGame from './StoneGame';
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
  const [board, setBoard] = useState(false);
  const [settings, setSettings] = useState(false);
  const [sound, setSound] = useState(false);
  const [low, setLow] = useState(false);
  const [notice, setNotice] = useState('');
  const [activity, setActivity] = useState<'stone' | 'plane'>();
  const [leaving, setLeaving] = useState(false);
  const [catalog, setCatalog] = useState<readonly (typeof destinations)[number][]>(destinations);
  const [feedback, setFeedback] = useState('');
  const [testOutcome, setTestOutcome] = useState<'beach' | 'home'>();
  const [ready, setReady] = useState(false);
  const control = useRef<SceneControl | null>(null);
  const rollPending = useRef(false);
  const audio = useRef<ReturnType<typeof startAmbience> | undefined>(undefined);
  const scene: SceneKey = stage === 'arrived' ? trip?.outcome === 'STAY_HOME' ? 'stay-home' : 'quy-nhon' : 'airport';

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
          if (active && result && !result.endedAt) { setTrip(result); setStage('arrived'); }
        }
      } catch { if (active) setNotice('브라우저 저장소를 열 수 없어요.'); }
      finally { if (active) setReady(true); }
    }
    if (process.env.NODE_ENV === 'development') {
      const mode = new URLSearchParams(window.location.search).get('previewTrip');
      if (mode === 'beach' || mode === 'home') setTestOutcome(mode);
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
      control.current?.showDice(result.diceFace);
      setTrip(result);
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
    try {
      await travelApi.end(trip.sessionId);
      try { sessionStorage.removeItem(activeKey); } catch { /* The ended session won't be restored. */ }
      control.current?.showDice(null);
      setTrip(undefined);
      setFeedback('');
      setActivity(undefined);
      setStage('airport');
    } catch (error) { setNotice((error as Error).message); }
    finally { setLeaving(false); }
  }

  function action(spot: Spot) {
    if (spot.id === 'roll') { void roll(); return; }
    if (spot.id === 'skip') setActivity('stone');
    else if (spot.id === 'plane') setActivity('plane');
    else setFeedback(spot.feedback ?? (spot.id === 'blanket' ? '이불 속에서 잠깐 쉬어요.' : '이대로 잠시 쉬어도 좋아요.'));
  }

  if (activity === 'plane') return <PaperPlane onExit={() => setActivity(undefined)}/>;
  const beach = scene === 'quy-nhon';
  const arrived = stage === 'arrived';
  const cancelled = trip?.outcome === 'STAY_HOME';
  return <main className="travel-app" data-place={scene}>
    <WorldView key={scene} scene={scene} low={low} control={control} onAction={action}/>
    <div className="travel-shade" aria-hidden="true"/>
    <header className="travel-header">
      <div className="travel-brand"><span aria-hidden="true">✈</span><div><strong>Breakdoze</strong><small>히든라운지</small></div></div>
      <nav aria-label="여행 설정">
        <button className="travel-control sound-control" aria-pressed={sound} onClick={toggleSound}>{sound ? '소리 끄기' : '소리 켜기'}</button>
        <button className="travel-control" onClick={() => setSettings(true)}>설정</button>
        {member ? <button className="travel-control" onClick={() => setAccount('profile')}>{member.nickname}</button> :
          <><button className="travel-control" onClick={() => setAccount('login')}>로그인</button>
            <button className="travel-control signup-control" onClick={() => setAccount('signup')}>회원가입</button></>}
      </nav>
    </header>

    {!arrived && <section className="airport-intro" aria-label="히든라운지 국제공항">
      <p className="airport-location">히든라운지 국제공항</p>
      <h1>자, 떠납시다!</h1>
      <p className="airport-description">주사위 한 번, 오늘의 짧은 여행.</p>
    </section>}

    {!arrived && <aside className="airport-board" data-open={board}>
      <button className="travel-control mobile-board" aria-expanded={board} onClick={() => setBoard(value => !value)}>출국 전광판 {board ? '닫기' : '보기'}</button>
      <div className="board-content">
        <h2><span aria-hidden="true">↗</span> 출국 전광판 <small>Departures</small></h2>
        <ol>{catalog.filter(place => place.slug !== 'stay-home').map((place, i) => {
          const available = travelPolicy.available.includes(place.slug) && (member || place.slug === travelPolicy.freeDestination);
          return <li key={place.slug} data-ready={available}>
            <span>{diceGlyphs[i]}</span><strong>{place.name}</strong><small>{available ? '탑승 가능' : '준비 중'}</small>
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

    {arrived && <section className="destination-heading">
      <div><p>{trip?.destination.code} <span>도착</span></p><h1>{beach ? '꾸이년 해변' : '내 방에 콕!'}</h1>
        <small>{beach ? '베트남 꾸이년' : '창밖에 조용히 비가 내려요.'}</small></div>
      <button className="travel-control" disabled={leaving} onClick={returnToAirport}>↶ 공항으로 돌아가기</button>
    </section>}

    {arrived && trip && <>
      <div className="activity-dock" aria-label="여행지에서 할 수 있는 일">
        {(beach ? [['walk', '해변 산책'], ['hammock', '해먹에 눕기'], ['shell', '조개 줍기'], ['skip', '물수제비']] :
          [['bed', '침대에 눕기'], ['window', '창밖 바라보기'], ['blanket', '이불 뒤집어쓰기'], ['plane', '종이비행기']])
          .map(([id, label]) => <button className="travel-control" key={id} onClick={() => control.current?.visit(id)}>{label}</button>)}
      </div>
      <TravelBubbles key={scene} slug={trip.destination.slug} member={!!member} onJoin={() => setAccount('signup')}/>
    </>}

    <div className="travel-help"><span><span className="desktop-help">바닥 클릭 · WASD / ↑↓←→ 이동</span><span className="touch-help">바닥 터치로 이동</span></span><span>드래그로 시점 돌리기</span></div>
    {feedback && !activity && <div className="feedback travel-notice" role="status">{feedback}</div>}
    {notice && <div className="feedback travel-notice error" role="alert">{notice} <button className="travel-control" onClick={() => setNotice('')}>닫기</button></div>}
    {activity === 'stone' && <StoneGame onThrow={count => control.current?.throwStone(count)} onClose={() => setActivity(undefined)}/>}

    {stage === 'ticket' && trip && <TravelDialog title={cancelled ? '항공편 결항' : '탑승권 발급 완료'} onClose={() => void returnToAirport()}>
      <div className="travel-ticket" data-cancelled={cancelled}>
        <div className="ticket-top"><span>Breakdoze</span><span>{cancelled ? '결항' : 'Boarding pass'}</span></div>
        <div className="ticket-body"><span>{cancelled ? '오늘의 항공편은 결항되었습니다.' : `주사위 ${trip.diceFace} · ${trip.destination.code}`}</span>
          <strong>{cancelled ? '꽝! 방콕' : trip.destination.name}</strong>
          <p>{cancelled ? '태국 방콕 대신, 내 방에 콕!' : '모래사장과 잔잔한 파도가 기다리고 있어요.'}</p>
        </div>
        <div className="ticket-stub"><span>{trip.sessionId.slice(0, 8).toUpperCase()}</span><button className="travel-primary" onClick={depart}>{cancelled ? '내 방으로' : '출발하기'}</button></div>
      </div>
    </TravelDialog>}

    {stage === 'flight' && <div className="travel-flight" data-cancelled={cancelled}>
      <span className="flight-icon" aria-hidden="true">{cancelled ? '⌂' : '✈'}</span>
      <p>{cancelled ? '집으로 돌아가는 중' : '꾸이년으로 가는 중'}</p>
      <button className="travel-control" onClick={() => setStage('arrived')}>연출 건너뛰기</button>
    </div>}

    {settings && <TravelDialog title="여행 설정" onClose={() => setSettings(false)}>
      <div className="travel-settings">
        <label><input type="checkbox" checked={sound} onChange={toggleSound}/> 환경음</label>
        <label><input type="checkbox" checked={low} onChange={toggleGraphics}/> 저사양 그래픽</label>
        <p>바닥을 클릭하거나 터치해 걸어요. 드래그하면 시점이 돌아가요. PC에서는 WASD, 방향키, 마우스 휠로도 조작할 수 있어요.</p>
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
