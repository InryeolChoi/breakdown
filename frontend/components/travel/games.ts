import type {TimingRound} from './TimingGame';

// Timing games by id. A spot opens one with `action: 'game', game: <id>` (Quy Nhon's stone skip
// uses its own spot id for compatibility). The scene plays the throw or pour itself.
const closeness = (power: number, sweet: number, steps: number, spread: number) =>
  Math.max(1, steps - Math.round(Math.abs(power - sweet) * spread));

export const games: Record<string, TimingRound> = {
  stone: {
    title: '물수제비', hint: '표시가 금빛 구간에 들어오면 돌을 던져보세요.', action: '돌 던지기', intro: '돌 세 개가 있어요.', tries: 3,
    score: power => closeness(power, .67, 6, 10),
    after: (count, left) => `${count}번 튀었어요. ${left}번 더 던질 수 있어요.`,
    done: scores => `세 번 던져 총 ${scores.reduce((sum, n) => sum + n, 0)}번 튀었어요.`,
  },
  ball: {
    title: '공 튕기기', hint: '표시가 금빛 구간에 들어오면 공을 높이 띄워 보세요.', action: '공 띄우기', intro: '비치볼을 다섯 번 띄울 수 있어요.', tries: 5,
    score: power => closeness(power, .67, 5, 12),
    after: (level, left) => `공이 ${['', '살짝', '조금', '적당히', '높이', '하늘 높이'][level]} 떠올랐어요. ${left}번 남았어요.`,
    done: scores => `가장 높이 띄운 공은 ${Math.max(...scores)}단계였어요.`,
  },
  snowball: {
    title: '눈덩이 과녁', hint: '표시가 금빛 구간에 들어오면 눈덩이를 던져 보세요.', action: '눈덩이 던지기', intro: '눈덩이 세 개를 뭉쳤어요.', tries: 3,
    score: power => closeness(power, .67, 5, 11),
    after: (ring, left) => `${ring === 5 ? '한가운데' : `${6 - ring}번째 원`}에 맞았어요. ${left}번 더 던질 수 있어요.`,
    done: scores => `세 번 던져 ${scores.reduce((sum, n) => sum + n, 0)}점이에요.`,
  },
  tea: {
    title: '차 따르기', hint: '찻잔이 알맞게 찰 때 주전자를 세워 보세요.', action: '따르기 멈추기', intro: '찻잔 세 개에 차를 따라요.', tries: 3,
    pace: 520, score: power => Math.round(power * 100),
    after: (fill, left) => `${fill < 55 ? '조금 모자라요' : fill > 88 ? '넘칠 뻔했어요' : '알맞게 찼어요'} (${fill}%). ${left}잔 남았어요.`,
    done: scores => `알맞게 따른 잔은 ${scores.filter(fill => fill >= 55 && fill <= 88).length}잔이에요.`,
  },
  archery: {
    title: '활쏘기', hint: '표시가 금빛 구간에 들어오면 시위를 놓으세요.', action: '활 쏘기', intro: '화살 세 대가 있어요.', tries: 3,
    sweet: .5, pace: 290, score: power => closeness(power, .5, 10, 22),
    after: (points, left) => `${points}점. ${left}대 남았어요.`,
    done: scores => `세 대 합계 ${scores.reduce((sum, n) => sum + n, 0)}점이에요.`,
  },
  photo: {
    title: '풍경 사진', hint: '봉우리가 창 가운데 올 때 셔터를 눌러 보세요.', action: '사진 찍기', intro: '필름이 세 장 남았어요.', tries: 3,
    sweet: .5, pace: 610, score: power => closeness(power, .5, 5, 12),
    after: (stars, left) => `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)} 사진이에요. ${left}장 남았어요.`,
    done: scores => `가장 잘 나온 사진은 별 ${Math.max(...scores)}개예요.`,
  },
};
