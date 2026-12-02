'use client';

import {useEffect, useState, type FormEvent} from 'react';
import {type Slug} from './catalog';
import {travelApi, type Bubble} from './mock-api';

const duration = 24000;

export default function TravelBubbles({slug, member, onJoin}: {slug: Slug; member: boolean; onJoin: () => void}) {
  const [visible, setVisible] = useState<Array<Bubble & {expires: number}>>([]);
  const [composer, setComposer] = useState(false);
  const [text, setText] = useState('');
  const [report, setReport] = useState<Bubble>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    let timers: ReturnType<typeof setTimeout>[] = [];
    void travelApi.bubbles(slug).then(list => {
      if (!active) return;
      timers = list.map((item, index) => setTimeout(() => {
        setVisible(items => items.some(entry => entry.id === item.id) ? items :
          [...items, {...item, expires: Date.now() + duration}].slice(-3));
      }, 2800 + index * 4200));
    }).catch(() => { if (active) setNotice('비눗방울을 불러오지 못했어요.'); });
    const cleanup = setInterval(() => {
      setVisible(items => items.some(item => item.expires <= Date.now()) ? items.filter(item => item.expires > Date.now()) : items);
    }, 500);
    return () => { active = false; timers.forEach(clearTimeout); clearInterval(cleanup); };
  }, [slug]);

  async function post(event: FormEvent) {
    event.preventDefault();
    try {
      const bubble = await travelApi.postBubble(slug, {text});
      setVisible(items => [...items, {...bubble, expires: Date.now() + duration}].slice(-3));
      setText('');
      setComposer(false);
      setNotice('비눗방울을 띄웠어요.');
    } catch (error) { setNotice((error as Error).message); }
  }
  async function sendReport(event: FormEvent) {
    event.preventDefault();
    if (!report) return;
    try {
      await travelApi.reportBubble(report.id, {reason});
      setVisible(items => items.filter(item => item.id !== report.id));
      setReport(undefined);
      setNotice('이 브라우저에 신고를 기록했어요.');
    } catch (error) { setNotice((error as Error).message); }
  }

  return <>
    <div className="travel-bubbles" aria-label="떠오르는 비눗방울" aria-live="polite">
      {visible.map((bubble, i) => <article key={bubble.id} className="travel-bubble" data-slot={i}>
        <p>{bubble.text}</p>
        <button aria-label="메시지 신고" onClick={() => { setReport(bubble); setReason(''); setNotice(''); }}>신고</button>
      </article>)}
    </div>
    <div className="bubble-dock">
      {notice && !report && <p className="travel-notice" role="status">{notice}</p>}
      {composer && member && <form className="travel-form bubble-composer" onSubmit={post}>
        <label htmlFor="travel-note">비눗방울에 담을 말</label>
        <textarea id="travel-note" autoFocus maxLength={100} value={text} onChange={event => setText(event.target.value)} required/>
        <div className="travel-button-row"><small>{text.length}/100</small><button className="travel-primary" disabled={!text.trim()}>띄우기</button></div>
      </form>}
      <button className="travel-control" aria-expanded={member ? composer : undefined} onClick={() => {
        setNotice('');
        if (member) setComposer(value => !value);
        else onJoin();
      }}>{composer && member ? '닫기' : '◯ 비눗방울 남기기'}</button>
    </div>
    {report && <TravelDialog title="메시지 신고" onClose={() => setReport(undefined)}>
      <form className="travel-form" onSubmit={sendReport}>
        <blockquote>{report.text}</blockquote>
        <label htmlFor="bubble-report-reason">신고 사유</label>
        <textarea id="bubble-report-reason" autoFocus maxLength={500} required value={reason} onChange={event => setReason(event.target.value)}/>
        <p>{notice || '체험 신고는 이 브라우저에 기록돼요.'}</p>
        <button className="travel-primary" disabled={!reason.trim()}>신고하기</button>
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
