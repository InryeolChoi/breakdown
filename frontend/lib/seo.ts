import type {Metadata} from 'next';

// Link previews (Kakao, Discord, Threads, Facebook, X, sponsor pages) read these tags.
// Bump the file name when an image changes: Kakao and others cache previews by URL.
export const siteName = '히든라운지 (Breakdoze)';
export const airportImage = {
  url: '/og/breakdoze-airport-v1.jpg', width: 1200, height: 630, type: 'image/jpeg',
  alt: '히든라운지 국제공항: 주사위를 던져 3D로 떠나는 짧은 여행',
};
export const loungeImage = {
  url: '/og/breakdoze-lounge-v1.jpg', width: 1200, height: 630, type: 'image/jpeg',
  alt: '히든라운지: 잠깐 쉬어가는 익명 대화',
};

type Image = typeof airportImage;

export function shareMetadata({title, description, image, path}: {
  title: string; description: string; image: Image; path?: string;
}): Metadata {
  return {
    title,
    description,
    ...(path ? {alternates: {canonical: path}} : {}),
    openGraph: {type: 'website', locale: 'ko_KR', siteName, title, description, images: [image], ...(path ? {url: path} : {})},
    twitter: {card: 'summary_large_image', title, description, images: [{url: image.url, alt: image.alt}]},
  };
}
