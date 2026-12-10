import type {Metadata} from 'next';
import Cafe from '../../components/Cafe';
import {loungeImage, shareMetadata} from '../../lib/seo';

export const metadata: Metadata = shareMetadata({
  title: '히든라운지 (Breakdoze) — 잠깐 쉬어가는 곳',
  description: '히든라운지에서 잠깐 쉬면서 나누는 익명 대화.',
  image: loungeImage,
  path: '/spatial',
});
export default function SpatialPage() { return <Cafe variant="spatial"/>; }
