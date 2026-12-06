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

/** Die face of a travel destination: its position in this catalog, matching the server's `dice_face`. */
export function diceFace(slug: string): number | null {
  const index = destinations.findIndex(place => place.slug === slug);
  return index < 0 || slug === 'stay-home' ? null : index + 1;
}

/**
 * The local destination to render for a place the server returned, or undefined when this build
 * cannot open it. A place must have a scene here (slug and sceneKey both match the local catalog)
 * and, for a normal trip, still be open to this user in the server catalog (listed, and not marked
 * `accessible: false`). The cancelled-flight room is not checked against the catalog: the server
 * keeps it open to everyone and the catalog is not needed to reopen it.
 */
export function playableDestination(
  place: {slug: string; sceneKey?: string} | undefined,
  catalog?: readonly {slug: string; accessible?: boolean}[],
): Destination | undefined {
  const local = place && destinations.find(item => item.slug === place.slug);
  if (!local || (place.sceneKey !== undefined && place.sceneKey !== local.sceneKey)) return undefined;
  if (local.slug !== 'stay-home' && catalog &&
    !catalog.some(item => item.slug === local.slug && item.accessible !== false)) return undefined;
  return local;
}

export const travelPolicy = {
  freeDestination: 'quy-nhon' as Slug,
  cancellationChance: 1 / 7,
  available: ['quy-nhon', 'stay-home'] as readonly Slug[],
};
