// data/ の地図データを検証する。エラーがあれば終了コード 1 で終わる。
// 使い方: node scripts/validate-data.ts [データのディレクトリ]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BuildingDetail, Campus, RouteGraphData } from '../src/lib/types.ts';
import { validateData, type Issue } from '../src/lib/validate.ts';

const dataDir = process.argv[2] ?? 'data';

function readJson<T>(path: string): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (e) {
    console.error(`${path} を読み込めません: ${(e as Error).message}`);
    process.exit(1);
  }
}

const campus = readJson<Campus>(join(dataDir, 'campus.json'));
const buildings: Record<string, BuildingDetail> = {};
const buildingsDir = join(dataDir, 'buildings');
if (existsSync(buildingsDir)) {
  for (const name of readdirSync(buildingsDir).sort()) {
    if (!name.endsWith('.json')) continue;
    buildings[name.slice(0, -'.json'.length)] = readJson<BuildingDetail>(join(buildingsDir, name));
  }
}

const graphPath = join(dataDir, 'graph.json');
const graph = existsSync(graphPath) ? readJson<RouteGraphData>(graphPath) : undefined;

const issues: Issue[] = validateData({
  campus,
  buildings,
  graph,
});

for (const issue of issues) {
  const label = issue.level === 'error' ? 'エラー' : '警告';
  console.log(`${label}: ${issue.where}: ${issue.message}`);
}
const errors = issues.filter((i) => i.level === 'error').length;
const warnings = issues.length - errors;
const rooms = Object.values(buildings).reduce(
  (n, b) => n + b.floors.reduce((m, f) => m + f.rooms.length, 0),
  0,
);
const shapes = Object.values(buildings).reduce(
  (n, b) => n + b.floors.reduce((m, f) => m + (f.shapes?.length ?? 0), 0),
  0,
);
const graphSummary = graph
  ? `、経路網のノード ${graph.nodes.length} 件・エッジ ${graph.edges.length} 件(推定で置いたノード ${graph.nodes.filter((n) => n.estimated).length} 件)`
  : '、経路網なし';
console.log(
  `建物 ${campus.buildings.length} 件、フロア図のある建物 ${Object.keys(buildings).length} 件、部屋 ${rooms} 件、図形 ${shapes} 件${graphSummary}を検証しました(エラー ${errors} 件、警告 ${warnings} 件)`,
);
if (errors > 0) process.exit(1);
