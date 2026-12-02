import type {Metadata} from 'next';
import TravelApp from '../components/travel/TravelApp';

const title = '히든라운지 (Breakdoze) — 자, 떠납시다!';
const description = '주사위를 던지고 일상에서 잠깐 벗어나는 짧은 온라인 여행.';
export const metadata: Metadata = {
  title,
  description,
  openGraph: {siteName: '히든라운지 (Breakdoze)', title, description},
};

export default function Home() {
  return <TravelApp/>;
}
