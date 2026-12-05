export interface PathCell {
  readonly x: number;
  readonly y: number;
}
export const monsterDirections = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const;
/** Literal bounded port of common/ZzzPath.h PATH and MapClass::PathFinding2.
 * This is the source's greedy/backtracking path, including partial fallback;
 * it is not A*. blocked includes terrain>1 and the request's stand snapshot. */
export function monsterPath(
  start: PathCell,
  target: PathCell,
  blocked: (x: number, y: number) => boolean,
): readonly PathCell[] | null {
  const inside = (x: number, y: number) =>
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 256 && y < 256;
  if (!inside(start.x, start.y) || !inside(target.x, target.y)) return null;
  const distance = (x: number, y: number, tx: number, ty: number) => (tx - x) ** 2 + (ty - y) ** 2;
  const attempt = (errorCheck: boolean): PathCell[] | null => {
    const hit = new Set<number>(),
      path: PathCell[] = [];
    let x = start.x,
      y = start.y,
      count = 0,
      direction = 0,
      failures = 0,
      first = true;
    const onPath = () => {
      for (let i = 0; i < count; i++) if (path[i]!.x === x && path[i]!.y === y) return i;
      return -1;
    };
    const forward = (dir: number) => {
      const [dx, dy] = monsterDirections[dir]!,
        nx = x + dx,
        ny = y + dy,
        key = nx + ny * 256;
      if (!inside(nx, ny)) return false;
      if (blocked(nx, ny) || hit.has(key)) {
        hit.add(key);
        return false;
      }
      return true;
    };
    for (let work = 0; work < 1024 && (x !== target.x || y !== target.y); work++) {
      let min = 10000000,
        chosen = 0;
      const inspect = (dir: number) => {
        const [dx, dy] = monsterDirections[dir]!,
          nx = x + dx,
          ny = y + dy,
          dist = distance(nx, ny, target.x, target.y);
        if (min > dist && inside(nx, ny) && !hit.has(nx + ny * 256)) {
          min = dist;
          chosen = dir;
        }
      };
      if (first) for (let i = 0; i < 8; i++) inspect(i);
      else {
        for (let i = direction + 7; i <= direction + 9; i++) inspect(i % 8);
        if (min === 10000000) for (let i = direction + 2; i <= direction + 6; i++) inspect(i % 8);
      }
      const last = monsterDirections[direction];
      // Source can carry -1 after backtracking and read before Dir. Preserve its
      // search order while bounding that undefined memory access to zero distance.
      const lastDist = last ? distance(x, y, x + last[0], y + last[1]) : 0;
      if (lastDist > min - 6 && lastDist < min + 6 && min >= 25) chosen = direction;
      first = false;
      let found = -1;
      if (min !== 10000000) {
        if (forward(chosen)) found = chosen;
        else if (errorCheck && forward((chosen + 7) % 8)) found = (chosen + 7) % 8;
        else if (errorCheck && forward((chosen + 1) % 8)) found = (chosen + 1) % 8;
        if (found >= 0) {
          const previous = onPath();
          if (previous !== -1) {
            hit.add(x + y * 256);
            count = previous;
          }
        } else hit.add(x + y * 256);
      }
      if (found >= 0) {
        direction = found;
        path[count] = { x, y };
        const [dx, dy] = monsterDirections[found]!;
        x += dx;
        y += dy;
        count++;
        if (count >= 15) return null;
      } else if (errorCheck) {
        count--;
        if (count < 0) return null;
        x = path[count]!.x;
        y = path[count]!.y;
        if (++failures >= 10) return null;
        direction = -1;
      } else {
        path[count] = { x, y };
        count++;
        return count >= 15 || count <= 1 ? null : path.slice(0, count);
      }
      if (work === 1023) return null;
    }
    path[count] = { x, y };
    count++;
    return count >= 15 || count <= 1 ? null : path.slice(0, count);
  };
  return attempt(true) ?? attempt(false);
}
