'use client';

import {useEffect, useRef, useState, type FormEvent} from 'react';
import {type Slug} from './catalog';
import {apiError, codePoints, travelApi, type Bubble} from './api';

const duration = 24000;

export default function TravelBubbles({slug, member, onJoin, onBubble, onGuestBubble, spatial}: {slug: Slug; member: boolean; onJoin: () => void; onBubble: (text: string) => void; onGuestBubble: (text: string) => void; spatial: boolean}) {
  const [visible, setVisible] = useState<Array<Bubble & {expires: number}>>([]);
  const [text, setText] = useState('');
  const [report, setReport] = useState<Bubble>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const composerInput = useRef<HTMLInputElement>(null);
  // The server counts Unicode code points, so an emoji is one character, not two.
  const length = codePoints(text.trim());
  const tooLong = length > 100;
  const bubbleRef = useRef(onBubble);
  bubbleRef.current = onBubble;
  const guestBubbleRef = useRef(onGuestBubble);
  guestBubbleRef.current = onGuestBubble;
  useEffect(() => {
    function focusComposer(event: KeyboardEvent) {
      if (!spatial || event.key !== 'Enter' || event.repeat || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (document.querySelector('.travel-world[data-vista="first"], .travel-world[data-activity="boat"], .travel-world[data-activity="sandcastle"], .travel-world[data-cafe-phase]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('button, a, input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('dialog[open], .stone-game')) return;
      event.preventDefault();
      composerInput.current?.focus();
    }
    window.addEventListener('keydown', focusComposer);
    return () => window.removeEventListener('keydown', focusComposer);
  }, [spatial]);
  useEffect(() => {
    let active = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    void travelApi.bubbles(slug, 5).then(newest => {
      if (!active) return;
      // The server answers newest first; float the older ones up first.
      timers = [...newest].reverse().map((item, index) => setTimeout(() => {
        guestBubbleRef.current(item.content);
        setVisible(items => items.some(entry => entry.id === item.id) ? items :
          [...items, {...item, expires: Date.now() + duration}].slice(-3));
      }, 2800 + index * 4200));
    }).catch(error => {
      if (active) setNotice(apiError(error).transient ? '비눗방울을 불러오지 못했어요. 잠시 후 다시 들러 주세요.' : apiError(error).message);
    });
    const cleanup = setInterval(() => {
      setVisible(items => items.some(item => item.expires <= Date.now()) ? items.filter(item => item.expires > Date.now()) : items);
    }, 500);
    return () => { active = false; timers.forEach(clearTimeout); clearInterval(cleanup); };
  }, [slug]);

  async function post(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || tooLong) return;
    if (!member) { onJoin(); return; }
    const focused = document.activeElement;
    try {
      const bubble = await travelApi.postBubble(slug, {content: text.trim()});
      setVisible(items => [...items, {...bubble, expires: Date.now() + duration}].slice(-3));
      bubbleRef.current(bubble.content);
      setText('');
      setNotice('비눗방울을 띄웠어요.');
      if (focused instanceof HTMLElement && document.activeElement === focused) focused.blur();
    } catch (error) {
      const failure = apiError(error);
      if (failure.code === 'AUTHENTICATION_REQUIRED') { setNotice('로그인이 필요해요.'); onJoin(); }
      else setNotice(failure.message);
    }
  }
  async function sendReport(event: FormEvent) {
    event.preventDefault();
    if (!report) return;
    try {
      await travelApi.reportBubble(report.id, {reason});
      setVisible(items => items.filter(item => item.id !== report.id));
      setReport(undefined);
      setNotice(travelApi.mode === 'mock' ? '이 브라우저에 신고를 기록했어요.' : '신고를 접수했어요. 운영자가 확인해요.');
    } catch (error) {
      const failure = apiError(error);
      // Expired or already hidden: it is gone from the list either way.
      if (failure.code === 'BUBBLE_NOT_FOUND' || failure.code === 'ALREADY_REPORTED') {
        setVisible(items => items.filter(item => item.id !== report.id));
        setReport(undefined);
      }
      setNotice(failure.message);
    }
  }

  return <>
    <div className="travel-bubbles" aria-label="떠오르는 비눗방울" aria-live="polite">
      {!spatial && visible.map((bubble, i) => <article key={bubble.id} className="travel-bubble" data-slot={i}>
        <p>{bubble.content}</p>{!bubble.mine || travelApi.mode === 'mock' ? <button aria-label="메시지 신고" onClick={() => { setReport(bubble); setReason(''); setNotice(''); }}>신고</button> : null}
      </article>)}
    </div>
    <div className="bubble-dock">
      {notice && !report && <p className="travel-notice" role="status">{notice}</p>}
      {visible.length > 0 && <button className="travel-control bubble-review-button" onClick={() => setReviewOpen(value => !value)} aria-expanded={reviewOpen}>떠 있는 이야기 {visible.length}</button>}
      {reviewOpen && <section className="bubble-review" aria-label="떠 있는 이야기">
        {visible.map(bubble => <article key={bubble.id}><p>{bubble.content}</p>{!bubble.mine || travelApi.mode === 'mock' ? <button className="travel-control" onClick={() => { setReport(bubble); setReason(''); setNotice(''); }}>신고</button> : <small>내 이야기</small>}</article>)}
      </section>}
      <form className="travel-form bubble-composer" onSubmit={post}>
        <label className="sr-only" htmlFor="travel-note">이곳에 남기고 싶은 이야기</label>
        <input ref={composerInput} id="travel-note" type="text" placeholder="이곳에 남기고 싶은 이야기가 있나요?" value={text} onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'Escape') event.currentTarget.blur();
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}/>
        <div className="bubble-send-row"><small data-over={tooLong || undefined}>{length}/100</small><button className="travel-primary" disabled={!text.trim() || tooLong}>비눗방울 날리기</button></div>
      </form>
    </div>
    {report && <TravelDialog title="메시지 신고" onClose={() => setReport(undefined)}>
      <form className="travel-form" onSubmit={sendReport}>
        <blockquote>{report.content}</blockquote>
        <label htmlFor="bubble-report-reason">신고 사유</label>
        <textarea id="bubble-report-reason" autoFocus required value={reason} onChange={event => setReason(event.target.value)}/>
        <p>{notice || (travelApi.mode === 'mock' ? '체험 신고는 이 브라우저에 기록돼요.' : '신고한 내용은 운영자가 확인해요.')}</p>
        <button className="travel-primary" disabled={!reason.trim() || codePoints(reason.trim()) > 500}>신고하기</button>
      </form>
    </TravelDialog>}
  </>;
}

export function TravelDialog({title, onClose, children}: {title: string; onClose: () => void; children: React.ReactNode}) {
  return <dialog className="travel-dialog" aria-label={title} ref={node => { if (node && !node.open) node.showModal(); }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="travel-dialog-head"><h2>{title}</h2><button type="button" className="travel-control" onClick={onClose}>닫기</button></div>
    {children}
  </dialog>;
}
