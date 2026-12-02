'use client';

import {useEffect, useRef, useState, type RefObject} from 'react';
import {type SceneControl} from './scenes/engine';
import {type Spot} from './scenes/model';
import {type SceneKey} from './catalog';

const worlds = {
  airport: () => import('./scenes/airport'),
  'quy-nhon': () => import('./scenes/beach'),
  'stay-home': () => import('./scenes/room'),
};

export default function WorldView({scene, low, control, onAction}: {
  scene: SceneKey;
  low: boolean;
  control: RefObject<SceneControl | null>;
  onAction: (spot: Spot) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const action = useRef(onAction);
  useEffect(() => { action.current = onAction; }, [onAction]);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState('3D 공간을 여는 중…');
  useEffect(() => {
    const node = host.current!;
    let active = true;
    let mounted: ReturnType<typeof import('./scenes/engine').mountWorld> | undefined;
    async function load() {
      try {
        const [{mountWorld}, {build}] = await Promise.all([import('./scenes/engine'), worlds[scene]()]);
        if (!active) return;
        mounted = mountWorld(node, build, low, spot => action.current(spot), setMessage);
        control.current = mounted;
        setMessage('');
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : '공간을 열 수 없어요.');
      }
    }
    void load();
    return () => { active = false; control.current = null; mounted?.dispose(); };
  }, [control, low, revision, scene]);
  return <>
    <div className="travel-world" ref={host} data-scene={scene}/>
    {message && <div className="world-status" role="status">
      <p>{message}</p>
      {message !== '3D 공간을 여는 중…' && <button onClick={() => { setMessage('3D 공간을 여는 중…'); setRevision(value => value + 1); }}>다시 열기</button>}
    </div>}
  </>;
}
