import type {Vector3} from 'three';
import type {Spot} from './model';

type Action =
  | {kind: 'free'}
  | {kind: 'sit' | 'lie'; spot: Spot; exit: Vector3}
  | {kind: 'gesture'; endsAt: number}
  | {kind: 'game'};

export type TravelMotion = 'idle' | 'walking' | 'running' | 'jumping' | 'falling' | 'landing' | 'wading' | 'swimming';

export function createCharacterState() {
  let action: Action = {kind: 'free'};
  return {
    get rest() { return action.kind === 'sit' || action.kind === 'lie' ? action : undefined; },
    get inGesture() { return action.kind === 'gesture'; },
    get canMove() { return action.kind === 'free'; },
    get canInteract() { return action.kind === 'free'; },
    get inGame() { return action.kind === 'game'; },
    restAt(spot: Spot, exit: Vector3) {
      action = {kind: spot.pose === 'sit' ? 'sit' : 'lie', spot, exit};
    },
    endRest() {
      if (action.kind !== 'sit' && action.kind !== 'lie') return undefined;
      const {exit} = action;
      action = {kind: 'free'};
      return exit;
    },
    gesture(endsAt: number) { action = {kind: 'gesture', endsAt}; },
    setGame(open: boolean) {
      if (open) action = {kind: 'game'};
      else if (action.kind === 'game') action = {kind: 'free'};
    },
    advance(time: number) {
      if (action.kind === 'gesture' && time >= action.endsAt) action = {kind: 'free'};
    },
    label(motion: TravelMotion) {
      switch (action.kind) {
        case 'free': return motion;
        case 'sit': return 'sitting';
        case 'lie': return 'lying';
        case 'gesture': return 'blowing-bubble';
        case 'game': return 'interacting';
      }
    },
  };
}

export function motionState({depth, swimming, verticalSpeed, airborne, landing, speed, runThreshold = 4.1}: {
  depth: number; swimming: boolean; verticalSpeed: number; airborne: boolean; landing: number; speed: number; runThreshold?: number;
}): TravelMotion {
  if (airborne) return verticalSpeed > 0 ? 'jumping' : 'falling';
  if (swimming) return 'swimming';
  if (landing > .55) return 'landing';
  if (depth > .065) return 'wading';
  if (speed > runThreshold) return 'running';
  return speed > .09 ? 'walking' : 'idle';
}
