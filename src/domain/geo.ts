/** A point on the earth, in degrees. */
export interface Point {
  lat: number;
  lng: number;
}

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/** The distance in a straight line. */
export function kmBetween(a: Point, b: Point): number {
  const half = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(half)));
}

/** The same points, with longitudes that can go past 180, so that Fiji is not torn apart. */
function unbroken(points: Point[]): Point[] {
  const first = points[0]?.lng ?? 0;
  return points.map(({ lat, lng }) => ({ lat, lng: lng - first > 180 ? lng - 360 : lng - first < -180 ? lng + 360 : lng }));
}

/** The middle of some points, and how far the farthest is from it. */
export function around(points: Point[]): { middle: Point; km: number } {
  const all = unbroken(points);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const lng = mean(all.map((point) => point.lng));
  const middle = { lat: mean(all.map(({ lat }) => lat)), lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng };
  return { middle, km: Math.max(...points.map((point) => kmBetween(middle, point))) };
}

const TILE = 256;
const MAX_ZOOM = 9;

export interface MapView {
  zoom: number;
  /** Every square picture of the map that is in view, with its place in the frame. */
  tiles: { x: number; y: number; left: number; top: number }[];
  /** Where each point is in the frame. */
  pins: { left: number; top: number }[];
}

/** Fits the points in a frame of this size, as close as they allow. Maps of this kind are cut into tiles of 256 pixels. */
export function fitMap(points: Point[], { width, height, margin }: { width: number; height: number; margin: number }): MapView {
  const places = unbroken(points).map(({ lat, lng }) => {
    const sine = Math.sin(rad(Math.max(-85, Math.min(85, lat))));
    return { x: lng / 360 + 0.5, y: 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI) };
  });
  const [xs, ys] = [places.map(({ x }) => x), places.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let zoom = MAX_ZOOM;
  const isTooWide = () => (right - left) * TILE * 2 ** zoom > width - 2 * margin || (bottom - top) * TILE * 2 ** zoom > height - 2 * margin;
  while (zoom > 1 && isTooWide()) zoom--;

  const count = 2 ** zoom;
  const size = TILE * count;
  const [startX, startY] = [((left + right) / 2) * size - width / 2, ((top + bottom) / 2) * size - height / 2];
  const tiles: MapView["tiles"] = [];
  for (let column = Math.floor(startX / TILE); column * TILE < startX + width; column++) {
    for (let y = Math.max(0, Math.floor(startY / TILE)); y < count && y * TILE < startY + height; y++) {
      tiles.push({ x: ((column % count) + count) % count, y, left: column * TILE - startX, top: y * TILE - startY });
    }
  }
  return { zoom, tiles, pins: places.map(({ x, y }) => ({ left: x * size - startX, top: y * size - startY })) };
}
