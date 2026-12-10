'use client';
import {useState} from 'react';

/** Links the terms and the privacy policy; opens them in a new tab so a trip or a chat in progress stays. */
export function LegalNote({prefix = '계속하면'}: {prefix?: string}) {
  return <p className="legal-note">{prefix} <a href="/terms" target="_blank" rel="noopener">이용약관</a>에 동의하고{' '}
    <a href="/privacy" target="_blank" rel="noopener">개인정보 처리방침</a>을 확인한 것으로 봅니다.</p>;
}

/**
 * The one-time self-declaration that the user is 14 or older (terms article 4), shared by the travel
 * app and the V1 chat pages. Nothing is asked beyond the answer, and an under-14 answer stores nothing.
 */
export function AgeCheck({onConfirm, formClass, primaryClass, secondaryClass}: {
  onConfirm: () => void; formClass: string; primaryClass: string; secondaryClass?: string;
}) {
  const [under, setUnder] = useState(false);
  return <div className={formClass}>
    <p>히든라운지는 만 14세 이상만 이용할 수 있어요.</p>
    {under ? <p role="alert">만 14세 미만은 이용할 수 없어요.</p> : <>
      <button type="button" className={primaryClass} onClick={onConfirm}>만 14세 이상이에요</button>
      <button type="button" className={secondaryClass} onClick={() => setUnder(true)}>만 14세 미만이에요</button></>}
    <LegalNote prefix="만 14세 이상을 선택하면"/>
  </div>;
}
