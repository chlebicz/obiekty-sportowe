export interface MapIndexFacilityRow {
  id: number;
  name: string;
  lng: number;
  lat: number;
  serviceTypes: string[];
  filters: string[];
  cards: string[];
}

export interface MapBounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export interface MapFacilitySummary {
  id: number;
  name: string;
}

export type MapObject =
  | {
      type: 'cluster';
      value: {
        count: number;
        location: { lng: number; lat: number };
        facilities?: MapFacilitySummary[];
      };
    }
  | {
      type: 'singleton';
      value: {
        id: number;
        location: { lng: number; lat: number };
      };
    };

export interface MapQueryParams {
  bounds: MapBounds;
  serviceTypes?: string[];
  filters?: string[];
  cards?: string[];
  name?: string;
  includeFacilities?: boolean;
}

interface PyramidLevel {
  count: number;
  xs: Float64Array;
  ys: Float64Array;
  lngs: Float64Array;
  lats: Float64Array;
  counts: Int32Array;
  /** For count === 1, index into FacilitySpatialIndex.ids/names; otherwise -1. */
  pointIndices: Int32Array;
  /** Offset into childIndices for this cluster's children in the next finer level. */
  childOffsets: Int32Array;
  childCounts: Int32Array;
  /** Flat array of child indices in level z + 1 (or raw point indices at MAX_ZOOM). */
  childIndices: Int32Array;
}

interface ClusterNode {
  x: number;
  y: number;
  lng: number;
  lat: number;
  count: number;
  pointIndex: number;
  children: number[];
}

const MIN_ZOOM = 0;
const MAX_ZOOM = 18;
const CLUSTER_RADIUS_PX = 110;
const TILE_EXTENT = 512;
const VIEWPORT_TILES = 2;
const TRIGRAM_SIMILARITY_THRESHOLD = 0.3;

function lngToX(lng: number): number {
  return lng / 360 + 0.5;
}

function latToY(lat: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  if (sin >= 1) return 0;
  if (sin <= -1) return 1;
  const y = 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
  return y < 0 ? 0 : y > 1 ? 1 : y;
}

/**
 * Computes PostgreSQL pg_trgm-compatible trigrams for a string:
 * lowercased alphanumeric words padded with 2 leading spaces and 1 trailing space.
 */
export function extractTrigrams(text: string): Set<string> {
  const trigrams = new Set<string>();
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words) return trigrams;

  for (const word of words) {
    const padded = `  ${word} `;
    for (let i = 0; i <= padded.length - 3; i++) {
      trigrams.add(padded.slice(i, i + 3));
    }
  }
  return trigrams;
}

export function trigramSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let intersection = 0;
  for (const t of smaller) {
    if (larger.has(t)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function lowerBound(arr: Float64Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(arr: Float64Array, target: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function packGridKey(gx: number, gy: number): number {
  // gx, gy are non-negative integers up to ~2^20; safe within IEEE 754 53-bit integers
  return gy * 16777216 + gx;
}

/**
 * In-memory spatial index and hierarchical clustering engine for map queries.
 *
 * - Unfiltered queries use a precomputed Supercluster-style zoom pyramid with
 *   X-sorted levels and binary search (~0.05–0.2 ms per query).
 * - Filtered queries use X-range binary search + BigInt bitmask filtering +
 *   spatial-hash greedy radius clustering (~0.1–0.5 ms per query).
 */
export class FacilitySpatialIndex {
  readonly size: number;

  private readonly ids: Int32Array;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly lngs: Float64Array;
  private readonly lats: Float64Array;
  private readonly names: string[];
  private nameTrigrams: Set<string>[] | null = null;

  private readonly serviceTypeBits = new Map<string, bigint>();
  private readonly filterBits = new Map<string, bigint>();
  private readonly cardBits = new Map<string, bigint>();
  private readonly serviceTypeMasks: bigint[];
  private readonly filterMasks: bigint[];
  private readonly cardMasks: bigint[];

  private readonly levels: PyramidLevel[];

  constructor(rows: MapIndexFacilityRow[]) {
    // Sort rows by Mercator X (equivalently longitude) so every range query
    // can binary-search [minX, maxX] directly in O(log N).
    const indexed = rows.map((row) => ({
      row,
      x: lngToX(row.lng),
      y: latToY(row.lat),
    }));
    indexed.sort((a, b) => a.x - b.x || a.y - b.y);

    const n = indexed.length;
    this.size = n;
    this.ids = new Int32Array(n);
    this.xs = new Float64Array(n);
    this.ys = new Float64Array(n);
    this.lngs = new Float64Array(n);
    this.lats = new Float64Array(n);
    this.names = new Array<string>(n);
    this.serviceTypeMasks = new Array<bigint>(n);
    this.filterMasks = new Array<bigint>(n);
    this.cardMasks = new Array<bigint>(n);

    for (let i = 0; i < n; i++) {
      const { row, x, y } = indexed[i];
      this.ids[i] = row.id;
      this.xs[i] = x;
      this.ys[i] = y;
      this.lngs[i] = row.lng;
      this.lats[i] = row.lat;
      this.names[i] = row.name;
      this.serviceTypeMasks[i] = this.encodeMask(
        row.serviceTypes,
        this.serviceTypeBits,
      );
      this.filterMasks[i] = this.encodeMask(row.filters, this.filterBits);
      this.cardMasks[i] = this.encodeMask(row.cards, this.cardBits);
    }

    this.levels = this.buildPyramid();
  }

  query({
    bounds,
    serviceTypes = [],
    filters = [],
    cards = [],
    name,
    includeFacilities = false,
  }: MapQueryParams): MapObject[] {
    if (this.size === 0) return [];

    const trimmedName = name?.trim() || undefined;
    const hasFilters =
      serviceTypes.length > 0 ||
      filters.length > 0 ||
      cards.length > 0 ||
      trimmedName !== undefined;

    const zoom = this.computeZoom(bounds);

    if (!hasFilters) {
      return this.queryPyramid(bounds, zoom, includeFacilities);
    }

    return this.queryFiltered(
      bounds,
      zoom,
      serviceTypes,
      filters,
      cards,
      trimmedName,
      includeFacilities,
    );
  }

  private encodeMask(values: string[], map: Map<string, bigint>): bigint {
    let mask = 0n;
    for (const val of values) {
      let bit = map.get(val);
      if (bit === undefined) {
        bit = 1n << BigInt(map.size);
        map.set(val, bit);
      }
      mask |= bit;
    }
    return mask;
  }

  private buildQueryMask(
    values: string[],
    map: Map<string, bigint>,
  ): bigint | null {
    let mask = 0n;
    for (const val of values) {
      const bit = map.get(val);
      if (bit === undefined) return null; // Unknown filter value -> 0 matches
      mask |= bit;
    }
    return mask;
  }

  private computeZoom(bounds: MapBounds): number {
    const xSpan = Math.abs(lngToX(bounds.neLng) - lngToX(bounds.swLng));
    const ySpan = Math.abs(latToY(bounds.swLat) - latToY(bounds.neLat));
    const maxSpan = Math.max(xSpan, ySpan, 1e-9);
    const rawZoom = Math.round(Math.log2(VIEWPORT_TILES / maxSpan));
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
  }

  private radiusForZoom(zoom: number): number {
    return CLUSTER_RADIUS_PX / (TILE_EXTENT * Math.pow(2, zoom));
  }

  private buildPyramid(): PyramidLevel[] {
    const levels = new Array<PyramidLevel>(MAX_ZOOM + 1);
    if (this.size === 0) {
      const empty = this.packLevel([]);
      for (let z = MIN_ZOOM; z <= MAX_ZOOM; z++) levels[z] = empty;
      return levels;
    }

    // Start from raw points as virtual level MAX_ZOOM + 1
    let currentNodes: ClusterNode[] = new Array<ClusterNode>(this.size);
    for (let i = 0; i < this.size; i++) {
      currentNodes[i] = {
        x: this.xs[i],
        y: this.ys[i],
        lng: this.lngs[i],
        lat: this.lats[i],
        count: 1,
        pointIndex: i,
        children: [i],
      };
    }

    for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
      const radius = this.radiusForZoom(z);
      const clustered = this.clusterNodes(currentNodes, radius);
      clustered.sort((a, b) => a.x - b.x || a.y - b.y);
      levels[z] = this.packLevel(clustered);
      currentNodes = clustered;
    }

    return levels;
  }

  /**
   * Single-pass O(M) greedy radius clustering using a spatial hash grid of cell size `radius`.
   * Each node only checks its 3x3 neighboring grid cells.
   */
  private clusterNodes(nodes: ClusterNode[], radius: number): ClusterNode[] {
    const m = nodes.length;
    if (m === 0) return [];

    const invR = 1 / radius;
    const radiusSq = radius * radius;
    const grid = new Map<number, number[]>();

    for (let i = 0; i < m; i++) {
      const gx = Math.floor(nodes[i].x * invR);
      const gy = Math.floor(nodes[i].y * invR);
      const key = packGridKey(gx, gy);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    const visited = new Uint8Array(m);
    const result: ClusterNode[] = [];

    for (let i = 0; i < m; i++) {
      if (visited[i]) continue;
      visited[i] = 1;

      const seed = nodes[i];
      let totalCount = seed.count;
      let sumX = seed.x * seed.count;
      let sumY = seed.y * seed.count;
      let sumLng = seed.lng * seed.count;
      let sumLat = seed.lat * seed.count;
      const children = [i];

      const gx = Math.floor(seed.x * invR);
      const gy = Math.floor(seed.y * invR);

      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0) continue;
          const bucket = grid.get(packGridKey(nx, ny));
          if (!bucket) continue;

          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (visited[j]) continue;

            const neighbor = nodes[j];
            const ddx = neighbor.x - seed.x;
            const ddy = neighbor.y - seed.y;
            if (ddx * ddx + ddy * ddy <= radiusSq) {
              visited[j] = 1;
              totalCount += neighbor.count;
              sumX += neighbor.x * neighbor.count;
              sumY += neighbor.y * neighbor.count;
              sumLng += neighbor.lng * neighbor.count;
              sumLat += neighbor.lat * neighbor.count;
              children.push(j);
            }
          }
        }
      }

      if (totalCount === 1) {
        result.push({
          x: seed.x,
          y: seed.y,
          lng: seed.lng,
          lat: seed.lat,
          count: 1,
          pointIndex: seed.pointIndex,
          children,
        });
      } else {
        result.push({
          x: sumX / totalCount,
          y: sumY / totalCount,
          lng: sumLng / totalCount,
          lat: sumLat / totalCount,
          count: totalCount,
          pointIndex: -1,
          children,
        });
      }
    }

    return result;
  }

  private packLevel(nodes: ClusterNode[]): PyramidLevel {
    const count = nodes.length;
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    const lngs = new Float64Array(count);
    const lats = new Float64Array(count);
    const counts = new Int32Array(count);
    const pointIndices = new Int32Array(count);
    const childOffsets = new Int32Array(count);
    const childCounts = new Int32Array(count);

    let totalChildren = 0;
    for (let i = 0; i < count; i++) {
      totalChildren += nodes[i].children.length;
    }
    const childIndices = new Int32Array(totalChildren);

    let offset = 0;
    for (let i = 0; i < count; i++) {
      const node = nodes[i];
      xs[i] = node.x;
      ys[i] = node.y;
      lngs[i] = node.lng;
      lats[i] = node.lat;
      counts[i] = node.count;
      pointIndices[i] = node.pointIndex;
      childOffsets[i] = offset;
      childCounts[i] = node.children.length;
      for (let c = 0; c < node.children.length; c++) {
        childIndices[offset++] = node.children[c];
      }
    }

    return {
      count,
      xs,
      ys,
      lngs,
      lats,
      counts,
      pointIndices,
      childOffsets,
      childCounts,
      childIndices,
    };
  }

  private queryPyramid(
    bounds: MapBounds,
    zoom: number,
    includeFacilities: boolean,
  ): MapObject[] {
    const level = this.levels[zoom];
    if (level.count === 0) return [];

    const minX = lngToX(bounds.swLng);
    const maxX = lngToX(bounds.neLng);
    // Mercator Y decreases as latitude increases
    const minY = latToY(bounds.neLat);
    const maxY = latToY(bounds.swLat);

    const start = lowerBound(level.xs, minX);
    const end = upperBound(level.xs, maxX);

    const results: MapObject[] = [];
    for (let i = start; i < end; i++) {
      const y = level.ys[i];
      if (y < minY || y > maxY) continue;

      const c = level.counts[i];
      if (c === 1) {
        const ptIdx = level.pointIndices[i];
        results.push({
          type: 'singleton',
          value: {
            id: this.ids[ptIdx],
            location: { lng: level.lngs[i], lat: level.lats[i] },
          },
        });
      } else {
        const value: {
          count: number;
          location: { lng: number; lat: number };
          facilities?: MapFacilitySummary[];
        } = {
          count: c,
          location: { lng: level.lngs[i], lat: level.lats[i] },
        };

        if (includeFacilities) {
          const facilities: MapFacilitySummary[] = [];
          this.collectLeafFacilities(zoom, i, facilities);
          facilities.sort((a, b) => a.name.localeCompare(b.name));
          value.facilities = facilities;
        }

        results.push({
          type: 'cluster',
          value,
        });
      }
    }

    return results;
  }

  private collectLeafFacilities(
    zoom: number,
    nodeIdx: number,
    out: MapFacilitySummary[],
  ): void {
    const level = this.levels[zoom];
    if (level.counts[nodeIdx] === 1) {
      const ptIdx = level.pointIndices[nodeIdx];
      out.push({ id: this.ids[ptIdx], name: this.names[ptIdx] });
      return;
    }

    const offset = level.childOffsets[nodeIdx];
    const count = level.childCounts[nodeIdx];

    if (zoom === MAX_ZOOM) {
      for (let i = 0; i < count; i++) {
        const ptIdx = level.childIndices[offset + i];
        out.push({ id: this.ids[ptIdx], name: this.names[ptIdx] });
      }
      return;
    }

    for (let i = 0; i < count; i++) {
      const childIdx = level.childIndices[offset + i];
      this.collectLeafFacilities(zoom + 1, childIdx, out);
    }
  }

  private queryFiltered(
    bounds: MapBounds,
    zoom: number,
    serviceTypes: string[],
    filters: string[],
    cards: string[],
    name: string | undefined,
    includeFacilities: boolean,
  ): MapObject[] {
    const reqServiceMask = this.buildQueryMask(
      serviceTypes,
      this.serviceTypeBits,
    );
    if (reqServiceMask === null) return [];

    const reqFilterMask = this.buildQueryMask(filters, this.filterBits);
    if (reqFilterMask === null) return [];

    const reqCardMask = this.buildQueryMask(cards, this.cardBits);
    if (reqCardMask === null) return [];

    let queryTrigrams: Set<string> | null = null;
    if (name !== undefined) {
      queryTrigrams = extractTrigrams(name);
      if (queryTrigrams.size === 0) return [];
      this.ensureNameTrigrams();
    }

    const minX = lngToX(bounds.swLng);
    const maxX = lngToX(bounds.neLng);
    const minY = latToY(bounds.neLat);
    const maxY = latToY(bounds.swLat);

    const start = lowerBound(this.xs, minX);
    const end = upperBound(this.xs, maxX);

    const matchingNodes: ClusterNode[] = [];
    for (let i = start; i < end; i++) {
      const y = this.ys[i];
      if (y < minY || y > maxY) continue;

      if (
        reqServiceMask !== 0n &&
        (this.serviceTypeMasks[i] & reqServiceMask) !== reqServiceMask
      ) {
        continue;
      }
      if (
        reqFilterMask !== 0n &&
        (this.filterMasks[i] & reqFilterMask) !== reqFilterMask
      ) {
        continue;
      }
      if (
        reqCardMask !== 0n &&
        (this.cardMasks[i] & reqCardMask) !== reqCardMask
      ) {
        continue;
      }
      if (
        queryTrigrams !== null &&
        trigramSimilarity(this.nameTrigrams![i], queryTrigrams) <=
          TRIGRAM_SIMILARITY_THRESHOLD
      ) {
        continue;
      }

      matchingNodes.push({
        x: this.xs[i],
        y,
        lng: this.lngs[i],
        lat: this.lats[i],
        count: 1,
        pointIndex: i,
        children: [i],
      });
    }

    if (matchingNodes.length === 0) return [];

    const radius = this.radiusForZoom(zoom);
    const clusters = this.clusterNodes(matchingNodes, radius);

    return clusters.map((cluster): MapObject => {
      if (cluster.count === 1) {
        return {
          type: 'singleton',
          value: {
            id: this.ids[cluster.pointIndex],
            location: { lng: cluster.lng, lat: cluster.lat },
          },
        };
      }

      const value: {
        count: number;
        location: { lng: number; lat: number };
        facilities?: MapFacilitySummary[];
      } = {
        count: cluster.count,
        location: { lng: cluster.lng, lat: cluster.lat },
      };

      if (includeFacilities) {
        const facilities: MapFacilitySummary[] = cluster.children.map(
          (nodeIdx) => {
            const ptIdx = matchingNodes[nodeIdx].pointIndex;
            return { id: this.ids[ptIdx], name: this.names[ptIdx] };
          },
        );
        facilities.sort((a, b) => a.name.localeCompare(b.name));
        value.facilities = facilities;
      }

      return {
        type: 'cluster',
        value,
      };
    });
  }

  private ensureNameTrigrams(): void {
    if (this.nameTrigrams !== null) return;
    this.nameTrigrams = this.names.map((n) => extractTrigrams(n));
  }
}
