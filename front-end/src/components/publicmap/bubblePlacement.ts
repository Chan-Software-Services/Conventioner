export const GAP = 8;
export const TAIL = 12;
export const INSET = 28;
const TAIL_EDGE = 20;

export interface Size {
  width: number;
  height: number;
}

export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BubblePlace {
  left: number;
  top: number;
  tailX: number;
  side: 'right' | 'left';
  vert: 'up' | 'down';
  shown: boolean;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

export function edgesIn(area: DOMRectReadOnly, box: DOMRectReadOnly): Edges {
  return {
    left: box.left - area.left,
    top: box.top - area.top,
    right: box.right - area.left,
    bottom: box.bottom - area.top,
  };
}

export function inView(area: Size, target: Edges): boolean {
  return (
    target.right > 0 && target.left < area.width && target.bottom > 0 && target.top < area.height
  );
}

const crowds = (box: Edges, other: Edges) =>
  box.left < other.right + GAP &&
  other.left - GAP < box.right &&
  box.top < other.bottom + GAP &&
  other.top - GAP < box.bottom;

export function placeBubble(
  area: Size,
  target: Edges,
  bubble: Size,
  clearOf: readonly Edges[] = [],
): BubblePlace {
  const x = (target.left + target.right) / 2;
  const roomUp = target.top - GAP - TAIL;
  const roomDown = area.height - target.bottom - GAP - TAIL;
  const vert = roomUp >= bubble.height || roomUp >= roomDown ? 'up' : 'down';
  const side = x - INSET + bubble.width > area.width - GAP ? 'left' : 'right';
  const opened = side === 'right' ? x - INSET : x - bubble.width + INSET;
  const left = Math.max(GAP, Math.min(opened, area.width - bubble.width - GAP));
  const rising = vert === 'up' ? target.top - TAIL - bubble.height : target.bottom + TAIL;
  const top = Math.max(GAP, Math.min(rising, area.height - bubble.height - GAP));
  const placed = (at: number, saying: 'right' | 'left'): BubblePlace => ({
    left: at,
    top,
    tailX: clamp(x - at, TAIL_EDGE, bubble.width - TAIL_EDGE),
    side: saying,
    vert,
    shown: inView(area, target),
  });
  const clear = (at: number) =>
    !clearOf.some((box) =>
      crowds({ left: at, top, right: at + bubble.width, bottom: top + bubble.height }, box),
    );
  if (clear(left)) return placed(left, side);

  const low = Math.max(GAP, x - bubble.width + TAIL_EDGE);
  const high = Math.min(area.width - bubble.width - GAP, x - TAIL_EDGE);
  const slid = clearOf
    .flatMap((box) => [box.left - GAP - bubble.width, box.right + GAP])
    .filter((at) => at >= low && at <= high && clear(at))
    .sort((a, b) => Math.abs(a - left) - Math.abs(b - left))[0];
  if (slid === undefined) return placed(left, side);
  return placed(slid, x - slid <= bubble.width / 2 ? 'right' : 'left');
}
