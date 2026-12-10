import type {Metadata} from 'next';
import Terms from '../../components/legal/Terms';

export const metadata: Metadata = {
  title: '이용약관 — 히든라운지 (Breakdoze)',
  description: '히든라운지 이용 조건과 운영자·이용자의 권리와 의무.',
};

export default function TermsPage() {
  return <Terms/>;
}
