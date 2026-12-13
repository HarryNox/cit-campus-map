import { describe, expect, it } from 'vitest';
import {
  addUpperFloorsToBuilding1,
  makeCampus,
  makeDetails,
  makeRoutingFixture,
  square,
} from './fixtures.test-helper.ts';
import type { BuildingDetail, Campus } from './types.ts';
import { polygonProblems, validateData } from './validate.ts';

function run(edit: (campus: Campus, buildings: Record<string, BuildingDetail>) => void = () => {}) {
  const campus = makeCampus();
  const buildings = Object.fromEntries(makeDetails().map((d) => [d.building, d]));
  edit(campus, buildings);
  const issues = validateData({ campus, buildings });
  return {
    errors: issues.filter((i) => i.level === 'error').map((i) => i.message),
    warnings: issues.filter((i) => i.level === 'warning').map((i) => i.message),
  };
}

describe('validateData', () => {
  it('正しいデータでは問題なし', () => {
    expect(run()).toEqual({ errors: [], warnings: [] });
  });

  it('部屋番号の重複(表記ゆれも同じ番号とみなす)', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: 'x', number: '５３０１', polygon: square(30, 0) });
    });
    expect(errors.some((e) => e.includes('部屋番号 "５３０１"') && e.includes('重複'))).toBe(true);
  });

  it('部屋 ID の重複', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: '5301', name: '別の部屋', polygon: square(30, 0) });
    });
    expect(errors.some((e) => e.includes('部屋 ID "5301"'))).toBe(true);
  });

  it('番号も室名もない部屋', () => {
    const { errors } = run((_, b) => {
      b['8'].floors[0].rooms.push({ id: 'blank', polygon: square(30, 0) });
    });
    expect(errors).toContain('部屋番号と室名のどちらもありません');
  });

  it('多角形の不正: 頂点不足・面積 0・交差・はみ出し', () => {
    const { errors } = run((_, b) => {
      const rooms = b['8'].floors[0].rooms;
      rooms[0].polygon = [
        [0, 0],
        [10, 0],
      ];
      rooms[1].polygon = [
        [0, 0],
        [10, 10],
        [20, 20],
      ];
      // 面積が 0 にならない形の交差(8 の字)
      rooms[2].polygon = [
        [0, 0],
        [20, 10],
        [20, 0],
        [0, 20],
      ];
      rooms.push({ id: 'far', name: '外', polygon: square(95, 95) });
    });
    expect(errors.some((e) => e.includes('3 個以上必要'))).toBe(true);
    expect(errors).toContain('面積が 0 です');
    expect(errors).toContain('辺が交差しています');
    expect(errors).toContain('図の範囲(width・height)からはみ出しています');
  });

  it('頂点が数値でない', () => {
    expect(
      polygonProblems([
        [0, 0],
        [1, Number.NaN],
        [2, 2],
      ])[0],
    ).toContain('数値ではありません');
    expect(polygonProblems('x')).toEqual(['多角形が配列ではありません']);
  });

  it('参照切れ: 建物・階・出典', () => {
    const { errors } = run((c, b) => {
      b['8'].floors.push({ id: '9', width: 10, height: 10, rooms: [] });
      b['8'].sources.push('unknown');
      b['99'] = { ...b['8'], building: '99' };
      c.map.sources.push('missing');
    });
    expect(errors).toContain('階 "9" が campus.json の 8号館 の階構成にありません');
    expect(errors).toContain('出典 "unknown" が campus.json の sources にありません');
    expect(errors).toContain('建物 "99" が campus.json にありません');
    expect(errors).toContain('出典 "missing" が sources にありません');
  });

  it('ファイル名と building の不一致', () => {
    const { errors } = run((_, b) => {
      b['5'].building = '8';
    });
    expect(errors.some((e) => e.includes('ファイル名と一致しません'))).toBe(true);
  });

  it('建物 ID の重複と日付の形式', () => {
    const { errors } = run((c) => {
      c.buildings.push({ ...c.buildings[0] });
      c.lastVerified = '2026/12/13';
    });
    expect(errors).toContain('建物 ID "5" が重複しています');
    expect(errors).toContain('lastVerified が YYYY-MM-DD の形式ではありません');
  });

  it('部屋番号が「号館+階」の規則に合わなければ警告', () => {
    const { errors, warnings } = run((_, b) => {
      b['5'].floors[0].rooms.push({ id: '5101', number: '5101', polygon: square(30, 0) });
    });
    expect(errors).toEqual([]);
    expect(warnings).toEqual(['部屋番号が「号館+階」(53..)の規則に合いません']);
  });
});

describe('validateData(図形)', () => {
  it('図形の不正: 頂点不足・面積 0・範囲外・使えない種類', () => {
    const { errors } = run((_, b) => {
      const shapes = b['5'].floors[0].shapes!;
      shapes.push({
        kind: 'corridor',
        polygon: [
          [0, 0],
          [10, 0],
        ],
      });
      shapes.push({
        kind: 'void',
        polygon: [
          [0, 0],
          [10, 10],
          [20, 20],
        ],
      });
      shapes.push({ kind: 'other', polygon: square(95, 50) });
      shapes.push({ kind: 'room' as never, polygon: square(30, 30) });
    });
    expect(errors.some((e) => e.includes('3 個以上必要'))).toBe(true);
    expect(errors).toContain('面積が 0 です');
    expect(errors).toContain('図の範囲(width・height)からはみ出しています');
    expect(errors).toContain('kind "room" は使えません');
  });

  it('外形(outline)のない階はエラー、図形のない階は警告', () => {
    const { errors, warnings } = run((_, b) => {
      b['5'].floors[0].shapes = b['5'].floors[0].shapes!.filter((s) => s.kind !== 'outline');
      delete b['8'].floors[0].shapes;
    });
    expect(errors).toContain('建物の外形(kind "outline")の図形がありません');
    expect(warnings).toContain('図形(shapes)がありません。部屋だけを描きます');
  });

  it('図の大きさの不正、部屋の種類の不正、kind のないトイレ', () => {
    const { errors, warnings } = run((_, b) => {
      b['8'].floors[0].width = 0;
      const wc = b['5'].floors[0].rooms[2];
      delete wc.kind;
      b['5'].floors[0].rooms[0].kind = 'hall' as never;
    });
    expect(errors).toContain('図の大きさ(width・height)が正の数ではありません');
    expect(errors).toContain('kind "hall" は使えません(room・toilet・common)');
    expect(warnings).toContain(
      'トイレの部屋は kind を "toilet" にしてください(図で WC の色になります)',
    );
  });
});

describe('validateData(経路網)', () => {
  function runGraph(edit: (fixture: ReturnType<typeof makeRoutingFixture>) => void = () => {}) {
    const fixture = makeRoutingFixture();
    edit(fixture);
    const issues = validateData({
      campus: fixture.campus,
      buildings: Object.fromEntries(fixture.details.map((d) => [d.building, d])),
      graph: fixture.graph,
    });
    return {
      errors: issues.filter((i) => i.level === 'error').map((i) => `${i.where}: ${i.message}`),
      warnings: issues.filter((i) => i.level === 'warning').map((i) => i.message),
    };
  }

  it('正しい経路網では問題なし', () => {
    expect(runGraph()).toEqual({ errors: [], warnings: [] });
  });

  it('孤立ノード', () => {
    const { errors } = runGraph(({ graph }) => {
      graph.nodes.push({ id: 'lonely', kind: 'outdoor', x: 1, y: 1 });
    });
    expect(errors).toContain('graph.json lonely: どのエッジにもつながっていません');
  });

  it('部屋の未接続(扉がない・扉が本体から切れている)', () => {
    const { errors } = runGraph(({ graph }) => {
      graph.nodes = graph.nodes.filter((n) => n.id !== '5-3-d-5302');
      graph.edges = graph.edges.filter((e) => e.from !== '5-3-d-5302');
      // 8103 の扉と廊下 c2 だけを本体から切り離す
      graph.edges = graph.edges.filter(
        (e) =>
          !['8-1-c1', '8-1-c3', '8-1-en'].some(
            (id) => [e.from, e.to].includes(id) && [e.from, e.to].includes('8-1-c2'),
          ),
      );
    });
    expect(errors.some((e) => e.includes('5302') && e.includes('扉のノードがありません'))).toBe(
      true,
    );
    expect(errors.some((e) => e.includes('ほかとつながっていないノードのまとまり'))).toBe(true);
    expect(errors.some((e) => e.includes('8103') && e.includes('本体につながっていません'))).toBe(
      true,
    );
  });

  it('上下階の不整合: 縦穴が結ばれていない、隣り合わない階を結ぶ、別の縦穴を結ぶ', () => {
    const missing = runGraph(({ graph }) => {
      graph.edges = graph.edges.filter((e) => e.kind !== 'elevator');
      // 孤立させないよう、1階のエレベーターは廊下にだけつながる
    });
    expect(missing.errors).toContain('graph.json 縦穴 "5-ev": 1階と 3階が結ばれていません');

    const skip = runGraph(({ campus, graph }) => {
      // 5号館を 1・2・3階にすると、1階と 3階は隣り合わない
      campus.buildings[0].floors.splice(1, 0, { id: '2', label: '2階' });
      void graph;
    });
    expect(skip.errors.some((e) => e.includes('上下に隣り合う階どうしを結んでください'))).toBe(
      true,
    );
    expect(skip.errors).toContain(
      'graph.json 縦穴 "5-st": 1階と 3階のあいだの階にノードがありません',
    );

    const mixed = runGraph(({ graph }) => {
      graph.nodes.find((n) => n.id === '5-1-s')!.shaft = 'other';
    });
    expect(mixed.errors.some((e) => e.includes('別の縦穴'))).toBe(true);
  });

  it('図のない階をはさむ縦の接続: 推定の印と根拠、同じ建物、縦穴の最も下の階', () => {
    expect(runGraph(addUpperFloorsToBuilding1)).toEqual({ errors: [], warnings: [] });

    const noNote = runGraph((f) => {
      addUpperFloorsToBuilding1(f);
      const e = f.graph.edges.find((x) => x.from === '1-en' && x.kind === 'stairs')!;
      delete e.estimated;
    });
    expect(noNote.errors.some((e) => e.includes('estimated: true と note(根拠)が必要'))).toBe(true);

    const upper = runGraph((f) => {
      addUpperFloorsToBuilding1(f);
      f.graph.edges.find((x) => x.from === '1-en' && x.kind === 'stairs')!.to = '1-3-s';
    });
    expect(upper.errors.some((e) => e.includes('最も下の階のノードと結んでください'))).toBe(true);

    const other = runGraph((f) => {
      addUpperFloorsToBuilding1(f);
      f.graph.edges.push({ from: '1-en', to: '5-3-s', kind: 'stairs', estimated: true, note: 'x' });
    });
    expect(other.errors.some((e) => e.includes('別の建物の入口と結んでいます'))).toBe(true);

    // 階段の縦のエッジで、図のない入口でないノード(屋外)と結ぶのは従来どおりエラー
    const outdoor = runGraph(({ graph }) => {
      graph.edges.push({ from: 'o-1', to: '5-1-s', kind: 'stairs' });
    });
    expect(
      outdoor.errors.some((e) => e.includes('stairs のエッジは stairs のノードどうしを結びます')),
    ).toBe(true);
  });

  it('参照切れ: ないノード・ない部屋・ない階、階をまたぐ walk', () => {
    const { errors } = runGraph(({ graph }) => {
      graph.edges.push({ from: '5-3-c1', to: 'nowhere', kind: 'walk' });
      graph.nodes.find((n) => n.id === '8-1-d-lect')!.room = 'no-room';
      graph.nodes.push({ id: 'x', kind: 'corridor', building: '8', floor: '9', x: 1, y: 1 });
      graph.edges.push({ from: 'x', to: '8-1-c1', kind: 'walk' });
      graph.edges.push({ from: '5-3-c1', to: '5-1-c1', kind: 'walk' });
    });
    expect(errors.some((e) => e.includes('ノード "nowhere" がありません'))).toBe(true);
    expect(errors.some((e) => e.includes('部屋 "no-room"'))).toBe(true);
    expect(errors.some((e) => e.includes('階 "9" が 8号館 の階構成にありません'))).toBe(true);
    expect(errors.some((e) => e.includes('walk は同じ建物・同じ階のノードどうしを結びます'))).toBe(
      true,
    );
  });

  it('階段・エレベーターのノードの位置に、その種類の図形がない', () => {
    const { errors } = runGraph(({ details }) => {
      // 5号館 3階の階段の図形を消し、1階のエレベーターの図形をノードから遠ざける
      const floor3 = details[0].floors.find((f) => f.id === '3')!;
      floor3.shapes = floor3.shapes!.filter((s) => s.kind !== 'stairs');
      const floor1 = details[0].floors.find((f) => f.id === '1')!;
      floor1.shapes!.find((s) => s.kind === 'elevator')!.polygon = square(0, 60);
    });
    expect(errors).toContain(
      'graph.json nodes[8](5-3-s): 階段の図形(shapes の kind "stairs")がこのノードの位置にありません',
    );
    expect(errors).toContain(
      'graph.json nodes[15](5-1-ev): エレベーターの図形(shapes の kind "elevator")がこのノードの位置にありません',
    );
  });

  it('図形のない階では、階段の図形の有無を調べない', () => {
    const { errors } = runGraph(({ details }) => {
      for (const floor of details[0].floors) delete floor.shapes;
    });
    expect(errors).toEqual([]);
  });

  it('縮尺のない階・入口の全体図の位置がない', () => {
    const { errors } = runGraph(({ details, graph }) => {
      delete details[1].floors[0].metersPerPixel;
      delete graph.nodes.find((n) => n.id === '8-1-en')!.campus;
    });
    expect(errors.some((e) => e.includes('metersPerPixel'))).toBe(true);
    expect(errors.some((e) => e.includes('campus: [x, y] が必要です'))).toBe(true);
  });
});
