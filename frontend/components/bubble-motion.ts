type Point = { x: number; y: number };
type Bubble = Point & {
  vx: number;
  born: number;
  seed: number;
};

const seats: Record<string, Point> = {
  '0': { x: .24, y: .25 },
  '1': { x: .74, y: .42 },
  '2': { x: .25, y: .64 },
  mine: { x: .60, y: .80 },
};

const ownSeats: readonly Point[] = [
  seats.mine, { x: .23, y: .83 }, { x: .78, y: .62 },
];

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function startBubbleMotion(field: HTMLDivElement) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const compact = window.matchMedia('(max-width: 760px)');
  const bubbles = new Map<HTMLElement, Bubble>();
  let frame = 0;
  let lastFrame = 0;

  function tick(now: number) {
    const step = lastFrame ? Math.min((now - lastFrame) / 1000, .05) : 0;
    lastFrame = now;
    const time = now / 1000;
    const width = field.clientWidth;
    const height = field.clientHeight;
    const nodes = [...field.querySelectorAll<HTMLElement>('.chat-bubble')];
    if (!width || !height || nodes.length === 0) {
      frame = 0;
      lastFrame = 0;
      return;
    }
    const active = nodes.filter(node => !node.classList.contains('bubble-burst') &&
      !(compact.matches && node.hasAttribute('data-popped')));
    if (active.length === 0) {
      bubbles.clear();
      frame = 0;
      lastFrame = 0;
      return;
    }

    for (const node of bubbles.keys()) {
      if (!active.includes(node)) bubbles.delete(node);
    }

    const circle = active.map(node => {
      const seat = node.dataset.slot === 'mine'
        ? ownSeats[Number(node.dataset.ownPosition)] ?? seats.mine
        : seats[node.dataset.slot ?? ''] ?? seats.mine;
      const radius = node.offsetWidth / 2;
      const home = {
        x: clamp(width * seat.x, radius, width - radius),
        y: clamp(height * seat.y, radius, height - radius),
      };
      let bubble = bubbles.get(node);
      if (!bubble) {
        const own = node.dataset.slot === 'mine';
        const direction = seat.x > .5 ? -1 : 1;
        let spawn = {
          x: clamp(home.x - direction * 26, radius, width - radius),
          y: clamp(home.y + 46, radius, height - radius),
        };
        if (own) {
          const input = field.parentElement?.querySelector('textarea');
          if (input) {
            const fieldRect = field.getBoundingClientRect();
            const inputRect = input.getBoundingClientRect();
            spawn = { x: inputRect.x - fieldRect.x + inputRect.width * .38, y: inputRect.y - fieldRect.y + inputRect.height / 2 };
          }
        }
        bubble = {
          ...spawn,
          vx: direction * 8,
          born: time,
          seed: Math.random() * Math.PI * 2,
        };
        bubbles.set(node, bubble);
      }
      return { node, bubble, radius, homeX: home.x };
    });

    const visibleCircles = circle.flatMap(({ node, bubble, radius, homeX }) => {
      const own = node.dataset.slot === 'mine';
      const age = time - bubble.born;
      const air = bubble.seed;
      const destinationX = homeX + Math.sin(time * .5 + air) * 22;
      const drag = Math.exp(-.96 * step);
      bubble.vx = clamp((bubble.vx + (destinationX - bubble.x) * .48 * step) * drag, -24, 24);
      bubble.x = clamp(bubble.x + bubble.vx * step, radius, width - radius);
      const rise = 14 + Math.sin(time * .48 + air) * 2;
      const launch = own ? 62 * Math.exp(-age * 1.7) : 0;
      bubble.y = Math.max(radius, bubble.y - (rise + launch) * step);
      node.style.left = `${bubble.x}px`;
      node.style.top = `${bubble.y}px`;
      node.style.opacity = String(Math.min(1, age / (own ? .24 : .7)));
      const scale = own ? 1 - .78 * (1 - Math.min(1, age / .95)) ** 2 : 1;
      if (own) node.style.setProperty('--bubble-launch-scale', String(scale));
      return age < .45 || bubble.y > height ? [] : [{ node, bubble, radius: radius * scale }];
    });

    const burst = new Set<HTMLElement>();
    for (const [index, first] of visibleCircles.entries()) {
      if (burst.has(first.node)) continue;
      const second = visibleCircles.slice(index + 1).find(other =>
        !burst.has(other.node) && Math.hypot(first.bubble.x - other.bubble.x, first.bubble.y - other.bubble.y)
          <= first.radius + other.radius);
      if (!second) continue;
      burst.add(first.node);
      burst.add(second.node);
    }
    for (const node of burst) {
      node.inert = true;
      node.classList.add('bubble-burst');
    }
    frame = requestAnimationFrame(tick);
  }

  function update() {
    if (reducedMotion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = 0;
      bubbles.clear();
      for (const node of field.querySelectorAll<HTMLElement>('.chat-bubble')) {
        node.style.removeProperty('left');
        node.style.removeProperty('top');
        node.style.removeProperty('opacity');
        node.style.removeProperty('--bubble-launch-scale');
      }
    } else if (!frame) {
      frame = requestAnimationFrame(tick);
    }
  }

  const children = new MutationObserver(update);
  children.observe(field, { childList: true });
  reducedMotion.addEventListener('change', update);
  update();
  return () => {
    cancelAnimationFrame(frame);
    children.disconnect();
    reducedMotion.removeEventListener('change', update);
  };
}
