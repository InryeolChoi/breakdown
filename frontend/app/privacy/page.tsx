import type {Metadata} from 'next';
import PrivacyPolicy from '../../components/legal/PrivacyPolicy';

export const metadata: Metadata = {
  title: '개인정보 처리방침 — 히든라운지 (Breakdoze)',
  description: '히든라운지가 처리하는 개인정보와 보관 기간, 이용자의 권리.',
};

export default function PrivacyPage() {
  return <PrivacyPolicy/>;
}
