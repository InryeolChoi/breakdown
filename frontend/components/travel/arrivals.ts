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
  'greek-island': {region: '그리스 산토리니', title: '칼데라 절벽 마을', welcome: '하얀 계단을 따라 바다 위 수영장으로 내려가 보세요.',
    ticket: '하얀 마을과 짙푸른 칼데라 바다가 기다려요.', flight: '산토리니로 가는 중', cafe: '절벽 카페'},
  'hong-kong-park': {region: '홍콩', title: '바닷가 놀이동산', welcome: '롤러코스터와 바이킹이 손님을 기다려요.',
    ticket: '항구가 내려다보이는 놀이기구가 기다려요.', flight: '홍콩으로 가는 중', cafe: '버블티 가판대'},
  'morocco-desert': {region: '모로코 사하라', title: '별이 쏟아지는 사막 캠프', welcome: '모닥불 곁에 앉거나 모래언덕에 올라 남은 노을을 보세요.',
    ticket: '붉은 모래언덕과 쏟아지는 별이 기다려요.', flight: '사하라로 가는 중', cafe: '캠프 찻자리'},
};
