// 実データ(data/)の経路網で、実際に直した経路が戻らないことを確かめる
import { describe, expect, it } from 'vitest';
import campusJson from '../../data/campus.json';
import graphJson from '../../data/graph.json';
import { buildRouteGraph, findRoute, parseEndpoint } from './graph.ts';
import type { BuildingDetail, Campus, RouteGraphData } from './types.ts';

const details = import.meta.glob<BuildingDetail>('../../data/buildings/*.json', {
  eager: true,
  import: 'default',
});
const graph = buildRouteGraph(
  graphJson as unknown as RouteGraphData,
  campusJson as unknown as Campus,
  Object.values(details),
);

function route(from: string, to: string) {
  const outcome = findRoute(graph, parseEndpoint(from)!, parseEndpoint(to)!, 'stairs');
  if (!outcome.ok) throw new Error(`${from} → ${to}: ${outcome.reason}`);
  return outcome.path;
}

describe('11号館の北口から南側への経路', () => {
  it.each(['11-3-kosaku', '11-1-enshu1'])(
    '%s → 5201 は、西門を回らず 1号館と 3号館のあいだを通る',
    (from) => {
      const path = route(from, '5201');
      expect(path.nodes).toContain('o-w1085');
      expect(path.nodes).not.toContain('o-guard');
      expect(path.nodes).not.toContain('o-w1000');
      expect(path.distance).toBeLessThan(250);
    },
  );

  it('3号館の西口へは、道の南端まで行って戻らずに直接入る', () => {
    const path = route('11-1-enshu1', 'b:3');
    expect(path.nodes.slice(-3)).toEqual(['o-n1085', 'o-w1085', '3-1-en-west']);
    expect(path.nodes).not.toContain('o-nb1150');
  });
});
