export const destinations = [
  {slug: 'bangkok', name: '태국 방콕 도심 리조트', code: 'BKK', sceneKey: 'bangkok'},
  {slug: 'quy-nhon', name: '베트남 꾸이년 해변', code: 'UIH', sceneKey: 'quy-nhon'},
  {slug: 'japan-onsen', name: '일본 산속의 눈 내리는 온천', code: 'JPN', sceneKey: 'japan-onsen'},
  {slug: 'greek-island', name: '그리스 산토리니 절벽 마을', code: 'JTR', sceneKey: 'greek-island'},
  {slug: 'hong-kong-park', name: '홍콩 놀이동산', code: 'HKG', sceneKey: 'hong-kong-park'},
  {slug: 'morocco-desert', name: '모로코 사하라 사막 캠프', code: 'ERH', sceneKey: 'morocco-desert'},
  {slug: 'stay-home', name: '꽝! 방콕', code: 'HOME', sceneKey: 'stay-home'},
] as const;

export type Destination = typeof destinations[number];
export type Slug = Destination['slug'];
export type SceneKey = 'airport' | Destination['sceneKey'];

export const travelPolicy = {
  freeDestination: 'quy-nhon' as Slug,
  cancellationChance: 1 / 7,
  available: ['quy-nhon', 'stay-home'] as readonly Slug[],
};
