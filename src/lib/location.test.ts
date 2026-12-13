import { describe, expect, it, vi } from 'vitest';
import campusJson from '../../data/campus.json';
import graphJson from '../../data/graph.json';
import referenceJson from '../../data/gps-reference-points.json';
import { makeRoutingFixture } from './fixtures.test-helper.ts';
import { buildRouteGraph } from './graph.ts';
import {
  CAMPUS_MARGIN_M,
  classifyFix,
  MAX_ACCURACY_M,
  nearestEntrance,
  statusMessage,
  trackLocation,
  type GeolocationLike,
  type LocationStatus,
} from './location.ts';
import { lonLatToMap, mapToLonLat, rotateLonLat } from './projection.ts';
import type { Campus, Point, RouteGraphData } from './types.ts';

const campus = campusJson as unknown as Campus;
const graphData = graphJson as unknown as RouteGraphData;
const reference = referenceJson as {
  points: { id: number; label: string; building: string; lat: number; lon: number }[];
};
const { projection } = campus.map;

/** 全体図上の点を緯度経度にした位置(誤差の半径つき) */
function fixAt(point: Point, accuracy = 10) {
  return { ...mapToLonLat(point, projection), accuracy };
}

function building(id: string) {
  const found = campus.buildings.find((b) => b.id === id);
  if (!found) throw new Error(id);
  return found;
}

const rms = (values: number[]) => Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);

describe('緯度経度 → 全体図の座標', () => {
  // 基準点は OSM の建物の角。全体図の建物は同じ OSM の輪郭を projection で描いているので、
  // 変換した基準点は図の建物の頂点に重なるはず(差は座標を 0.1 m に丸めた分だけ)
  it('基準点 14 点が全体図の建物の角に重なる', () => {
    expect(reference.points).toHaveLength(14);
    const errors = reference.points.map((p) => {
      const at = lonLatToMap(p.lon, p.lat, projection);
      return Math.min(
        ...building(p.building).polygon.map((v) => Math.hypot(v[0] - at[0], v[1] - at[1])),
      );
    });
    expect(Math.max(...errors)).toBeLessThan(0.1);
    expect(rms(errors)).toBeLessThan(0.06);
  });

  // 基準点からアフィン変換を最小二乗で当てはめ、projection と比べる。
  // 基準点のない南東の端(野球場の側)でも外挿のずれがないことを確かめる
  it('基準点から最小二乗で求めたアフィン変換と一致し、基準点のない南東端でもずれない', () => {
    const local = (lat: number, lon: number) => rotateLonLat(lon, lat, projection.origin, 0);
    const pairs = reference.points.map((p) => {
      const at = lonLatToMap(p.lon, p.lat, projection);
      const vertex = building(p.building).polygon.reduce((a, b) =>
        Math.hypot(a[0] - at[0], a[1] - at[1]) <= Math.hypot(b[0] - at[0], b[1] - at[1]) ? a : b,
      );
      return { from: local(p.lat, p.lon), to: vertex };
    });
    const affine = fitAffine(pairs);
    const residuals = pairs.map(({ from, to }) => {
      const [x, y] = affine(from);
      return Math.hypot(x - to[0], y - to[1]);
    });
    expect(rms(residuals)).toBeLessThan(0.06);
    // 敷地の全頂点(南東端を含む)で、当てはめた変換と projection の差
    const gaps = campus.site.map((v) => {
      const { lat, lon } = mapToLonLat(v, projection);
      const [x, y] = affine(local(lat, lon));
      return Math.hypot(x - v[0], y - v[1]);
    });
    expect(Math.max(...gaps)).toBeLessThan(0.3);
  });

  it('逆変換で元に戻る', () => {
    const p: Point = [400, 250];
    const { lat, lon } = mapToLonLat(p, projection);
    const back = lonLatToMap(lon, lat, projection);
    expect(back[0]).toBeCloseTo(p[0], 6);
    expect(back[1]).toBeCloseTo(p[1], 6);
  });
});

/** [x, y] → [a x + b y + c, d x + e y + f] を最小二乗で求める */
function fitAffine(pairs: { from: Point; to: Point }[]): (p: Point) => Point {
  const solve3 = (m: number[][], v: number[]): number[] => {
    const a = m.map((row, i) => [...row, v[i]]);
    for (let col = 0; col < 3; col++) {
      const pivot = a
        .slice(col)
        .reduce(
          (best, row, i) => (Math.abs(row[col]) > Math.abs(a[best][col]) ? col + i : best),
          col,
        );
      [a[col], a[pivot]] = [a[pivot], a[col]];
      for (let r = 0; r < 3; r++) {
        if (r === col) continue;
        const f = a[r][col] / a[col][col];
        for (let c = col; c < 4; c++) a[r][c] -= f * a[col][c];
      }
    }
    return a.map((row, i) => row[3] / row[i]);
  };
  const ata = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const atx = [0, 0, 0];
  const aty = [0, 0, 0];
  for (const { from, to } of pairs) {
    const row = [from[0], from[1], 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) ata[i][j] += row[i] * row[j];
      atx[i] += row[i] * to[0];
      aty[i] += row[i] * to[1];
    }
  }
  const [a, b, c] = solve3(ata, atx);
  const [d, e, f] = solve3(ata, aty);
  return ([x, y]) => [a * x + b * y + c, d * x + e * y + f];
}

describe('classifyFix(キャンパスの内外・精度)', () => {
  it('5号館の中の点は、5号館付近として出す', () => {
    const result = classifyFix(fixAt(building('5').label), campus);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.near?.id).toBe('5');
    expect(result.point[0]).toBeCloseTo(building('5').label[0], 6);
  });

  it('建物の間の屋外の点は、近い建物の名前を出す', () => {
    // 7号館の北の入口の少し北(屋外)
    const result = classifyFix(fixAt([233, 230]), campus);
    expect(result).toMatchObject({ kind: 'ok', near: { id: '7' } });
  });

  it('キャンパスから離れた点は外(敷地までの距離つき)', () => {
    const result = classifyFix({ lat: 35.6895, lon: 139.6917, accuracy: 10 }, campus);
    expect(result.kind).toBe('outside');
    if (result.kind !== 'outside') return;
    expect(result.distance).toBeGreaterThan(20000);
  });

  it('敷地の外でも、門の前など近くなら構内とみなす', () => {
    // 敷地の南西の角(12, 290.9)のさらに西
    expect(classifyFix(fixAt([12 - CAMPUS_MARGIN_M + 10, 290]), campus).kind).toBe('ok');
    expect(classifyFix(fixAt([12 - CAMPUS_MARGIN_M - 10, 290]), campus).kind).toBe('outside');
  });

  it(`誤差が ${MAX_ACCURACY_M} m を超えると出さない(ちょうどなら出す)`, () => {
    const p = building('8').label;
    expect(classifyFix(fixAt(p, MAX_ACCURACY_M), campus).kind).toBe('ok');
    expect(classifyFix(fixAt(p, MAX_ACCURACY_M + 1), campus)).toEqual({
      kind: 'inaccurate',
      accuracy: MAX_ACCURACY_M + 1,
    });
    expect(classifyFix(fixAt(p, Number.NaN), campus).kind).toBe('inaccurate');
  });

  it('誤差が大きくても、誤差を見込んで外なら外と言う', () => {
    const far = classifyFix({ lat: 35.7, lon: 140.1, accuracy: 500 }, campus);
    expect(far.kind).toBe('outside');
    // 敷地から 100 m で誤差 200 m は内外が分からないので、精度不足
    const near = classifyFix(fixAt([12 - 100, 290], 200), campus);
    expect(near.kind).toBe('inaccurate');
  });
});

describe('nearestEntrance(最寄りの建物の入口)', () => {
  it('テスト用の経路網: 全体図上で最も近い入口を選ぶ', () => {
    const fixture = makeRoutingFixture();
    const graph = buildRouteGraph(fixture.graph, fixture.campus, fixture.details);
    // 5号館の南口(全体図の 20, 30)と 8号館の北口(55, 30)、1号館の入口(20, 45)
    expect(nearestEntrance(graph, [22, 33])?.node.id).toBe('5-1-en');
    expect(nearestEntrance(graph, [50, 31])?.node.id).toBe('8-1-en');
    expect(nearestEntrance(graph, [21, 44])?.node.id).toBe('1-en');
    const found = nearestEntrance(graph, [20, 34]);
    expect(found?.distance).toBeCloseTo(4);
  });

  it('実データ: 5号館の北の屋外では 5号館の北西口・北東口、8号館の西では 8号館の西口', () => {
    const graph = buildRouteGraph(graphData, campus, []);
    expect(nearestEntrance(graph, [150, 178])?.node.id).toBe('5-1-en-nw');
    expect(nearestEntrance(graph, [192, 178])?.node.id).toBe('5-1-en-ne');
    expect(nearestEntrance(graph, [100, 250])?.node.id).toBe('8-1-en-west');
  });

  it('入口がない経路網では undefined', () => {
    const graph = buildRouteGraph({ nodes: [], edges: [] }, campus, []);
    expect(nearestEntrance(graph, [0, 0])).toBeUndefined();
  });
});

/** 呼び出しを記録する Geolocation の代わり */
function fakeGeolocation() {
  let success: PositionCallback | undefined;
  let failure: PositionErrorCallback | undefined | null;
  const geo = {
    watchPosition: vi.fn((s: PositionCallback, f?: PositionErrorCallback | null) => {
      success = s;
      failure = f;
      return 7;
    }),
    getCurrentPosition: vi.fn((s: PositionCallback, f?: PositionErrorCallback | null) => {
      success = s;
      failure = f;
    }),
    clearWatch: vi.fn(),
  };
  return {
    geo: geo as unknown as GeolocationLike,
    calls: geo,
    succeed(point: Point, accuracy = 10) {
      const { lat, lon } = mapToLonLat(point, projection);
      success?.({
        coords: { latitude: lat, longitude: lon, accuracy },
        timestamp: 0,
      } as GeolocationPosition);
    },
    fail(code: 1 | 2 | 3) {
      failure?.({ code, message: '' } as GeolocationPositionError);
    },
  };
}

function track(geolocation: GeolocationLike | undefined, secure = true, once = false) {
  const statuses: LocationStatus[] = [];
  const stop = trackLocation({
    geolocation,
    secure,
    campus,
    once,
    onstatus: (s) => statuses.push(s),
  });
  return { statuses, stop, kinds: () => statuses.map((s) => s.kind) };
}

describe('trackLocation(取得の状態とエラー)', () => {
  it('HTTPS でないページでは使えない', () => {
    const fake = fakeGeolocation();
    const t = track(fake.geo, false);
    expect(t.statuses).toEqual([{ kind: 'unsupported', reason: 'insecure' }]);
    expect(fake.calls.watchPosition).not.toHaveBeenCalled();
  });

  it('Geolocation API がないブラウザ', () => {
    expect(track(undefined).statuses).toEqual([{ kind: 'unsupported', reason: 'api' }]);
  });

  it('追い続け、位置が変わるたびに知らせ、止めると clearWatch する', () => {
    const fake = fakeGeolocation();
    const t = track(fake.geo);
    expect(fake.calls.watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      expect.objectContaining({ enableHighAccuracy: true }),
    );
    fake.succeed(building('5').label);
    fake.succeed(building('8').label, 80);
    expect(t.kinds()).toEqual(['waiting', 'ok', 'inaccurate']);
    t.stop();
    expect(fake.calls.clearWatch).toHaveBeenCalledWith(7);
    // 止めたあとに届いた位置は無視する
    fake.succeed(building('5').label);
    expect(t.kinds()).toHaveLength(3);
  });

  it('許可されなかったら止めて知らせる', () => {
    const fake = fakeGeolocation();
    const t = track(fake.geo);
    fake.fail(1);
    expect(t.kinds()).toEqual(['waiting', 'denied']);
    expect(fake.calls.clearWatch).toHaveBeenCalled();
  });

  it('最初の位置が出る前のタイムアウト・取得失敗は止めて知らせる', () => {
    const a = fakeGeolocation();
    const ta = track(a.geo);
    a.fail(3);
    expect(ta.kinds()).toEqual(['waiting', 'timeout']);
    const b = fakeGeolocation();
    const tb = track(b.geo);
    b.fail(2);
    expect(tb.kinds()).toEqual(['waiting', 'unavailable']);
  });

  it('一度位置が出たあとの一時的なタイムアウトは無視して前の位置を残す', () => {
    const fake = fakeGeolocation();
    const t = track(fake.geo);
    fake.succeed(building('5').label);
    fake.fail(3);
    fake.fail(2);
    expect(t.kinds()).toEqual(['waiting', 'ok']);
    expect(fake.calls.clearWatch).not.toHaveBeenCalled();
    // 許可の取り消しは知らせる
    fake.fail(1);
    expect(t.kinds()).toEqual(['waiting', 'ok', 'denied']);
  });

  it('1 回だけの取得は getCurrentPosition を使い、エラーはいつも知らせる', () => {
    const fake = fakeGeolocation();
    const t = track(fake.geo, true, true);
    expect(fake.calls.getCurrentPosition).toHaveBeenCalled();
    expect(fake.calls.watchPosition).not.toHaveBeenCalled();
    fake.fail(3);
    expect(t.kinds()).toEqual(['waiting', 'timeout']);
  });
});

describe('statusMessage', () => {
  it('状態ごとに文を出す(待機中は空)', () => {
    expect(statusMessage({ kind: 'idle' })).toBe('');
    expect(statusMessage({ kind: 'denied' })).toMatch(/許可/);
    expect(statusMessage({ kind: 'timeout' })).toMatch(/時間内/);
    expect(statusMessage({ kind: 'unavailable' })).toMatch(/取得できません/);
    expect(statusMessage({ kind: 'unsupported', reason: 'api' })).toMatch(/対応していません/);
    expect(statusMessage({ kind: 'unsupported', reason: 'insecure' })).toMatch(/HTTPS/);
    expect(statusMessage({ kind: 'outside', distance: 1234, accuracy: 10 })).toMatch(
      /キャンパスの外.*約 1\.2 km/,
    );
    expect(statusMessage({ kind: 'inaccurate', accuracy: 120 })).toMatch(/誤差 約 120 m/);
    expect(
      statusMessage({ kind: 'ok', point: [0, 0], accuracy: 7.4, near: building('5') }),
    ).toMatch(/^5号館付近（誤差 約 7 m）/);
  });
});
