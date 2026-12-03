import type {SceneKey} from './catalog';

// What the traveler reads on the way to and on arrival at each explorable place. Quy Nhon's copy
// is the original wording.
export type Arrival = {region: string; title: string; welcome: string; ticket: string; flight: string; cafe: string};

export const arrivals: Partial<Record<SceneKey, Arrival>> = {
  'quy-nhon': {region: '베트남 꾸이년', title: '꾸이년 해변', welcome: '야자수 사이로 난 길을 따라 걸어보세요.',
    ticket: '모래사장과 잔잔한 파도가 기다리고 있어요.', flight: '꾸이년으로 가는 중', cafe: '해변 카페'},
  bangkok: {region: '태국 방콕', title: '루프탑 리조트', welcome: '도시 위 수영장에서 노을을 기다려 보세요.',
    ticket: '구름 높이의 수영장과 황금빛 스카이라인이 기다려요.', flight: '방콕으로 가는 중', cafe: '스카이 바'},
  'japan-onsen': {region: '일본 산골', title: '눈 내리는 노천온천', welcome: '눈 덮인 돌길을 따라 김이 오르는 탕으로 가 보세요.',
    ticket: '함박눈과 따뜻한 온천물이 기다려요.', flight: '눈 내리는 산골로 가는 중', cafe: '여관 찻방'},
  'alps-train': {region: '스위스 알프스', title: '파노라마 열차', welcome: '객차를 걸어 다니다 창가에 앉아 풍경을 보세요.',
    ticket: '빙하와 호수 사이를 달리는 열차가 기다려요.', flight: '알프스로 가는 중', cafe: '파노라마 카페'},
  'hong-kong-park': {region: '홍콩', title: '바닷가 놀이동산', welcome: '롤러코스터와 바이킹이 손님을 기다려요.',
    ticket: '항구가 내려다보이는 놀이기구가 기다려요.', flight: '홍콩으로 가는 중', cafe: '버블티 가판대'},
  'china-teahouse': {region: '중국 항저우', title: '대숲 찻집', welcome: '연못을 건너 찻집 마루에 앉아 보세요.',
    ticket: '대나무 숲과 따뜻한 차 한 잔이 기다려요.', flight: '찻집으로 가는 중', cafe: '찻집'},
};
