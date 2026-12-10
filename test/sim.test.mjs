// node test/sim.test.mjs
import { Sim, JOB_MAX, DAY_LEN, MORNING_END, EVENING, NIGHT, BASE_CAP, LOT_CAP, GARAGE_CAP } from '../js/sim.js';
import { autoBuild, useItems, botGame } from '../tools/bot.mjs';
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('✗', msg); } };

function invariants(sim, tag) {
  const N = sim.W * sim.H;
  let road = 0, bridge = 0;
  for (const [, k] of sim.paid) k === 'road' ? road++ : bridge++;
  ok(sim.inv.road + road === sim.got.road, `${tag} 道路對帳 ${sim.inv.road}+${road}≠${sim.got.road}`);
  ok(sim.inv.bridge + bridge === sim.got.bridge, `${tag} 橋對帳`);
  let hw = 0; for (const e of sim.edges.values()) if (e.hw) hw++;
  ok(sim.inv.hw + hw === sim.got.hw, `${tag} 高架對帳`);
  ok(sim.inv.ring + sim.rings.size === sim.got.ring, `${tag} 圓環對帳`);
  const lots = sim.buildings.filter((b) => b.type === 'lot' && !b.removed);
  ok(sim.inv.lot + lots.length === sim.got.lot, `${tag} 停車場對帳`);
  ok(sim.inv.garage + sim.buildings.reduce((n, b) => n + (b.garage || 0), 0) === sim.got.garage, `${tag} 室內停車對帳`);
  for (const l of lots) ok(sim.bld[l.cells[0]] === l.id && sim.buildings[l.owner].lots.includes(l.id), `${tag} 停車場歸屬`);
  ok(sim.inv.light + sim.lights.size === sim.got.light, `${tag} 紅綠燈對帳`);
  let tun = 0; for (const e of sim.edges.values()) if (e.tun) tun++;
  ok(sim.inv.tun + tun === sim.got.tun, `${tag} 隧道對帳`);
  for (const i of sim.paid.keys()) ok(!sim.mount[i], `${tag} 山上有路`);
  for (let i = 0; i < N; i++) {
    if (sim.bld[i] < 0 && sim.nb[i].size > 0) ok(sim.paid.has(i), `${tag} 路格 ${i} 沒付費`);
    for (const [j, e] of sim.nb[i]) ok(sim.nb[j].get(i) === e, `${tag} 邊不對稱`);
  }
  const lockCount = new Map();
  const asg = new Map(), pres = new Map();
  for (const c of sim.cars) {
    ok(Number.isFinite(c.t), `${tag} 車 t 非數字`);
    if (c.onRoad) ok(sim.nb[c.path[c.i]].has(c.path[c.i + 1]), `${tag} 車在不存在的路上`);
    if (c.lock >= 0) lockCount.set(c.lock, (lockCount.get(c.lock) || 0) + 1);
    if (c.target >= 0) asg.set(c.target, (asg.get(c.target) || 0) + 1);
    if (c.state === 'work' || c.state === 'shop') pres.set(c.target, (pres.get(c.target) || 0) + 1);
    ok((c.target >= 0) === (c.state === 'go' || c.state === 'work' || c.state === 'shop'), `${tag} 車 ${c.id} 狀態 ${c.state} 與目標 ${c.target} 不一致`);
  }
  for (const [n, k] of sim.locks) ok((lockCount.get(n) || 0) === k, `${tag} 路口鎖數不符 ${n}: ${k} vs ${lockCount.get(n) || 0}`);
  for (const b of sim.buildings) {
    if (b.type !== 'office') continue;
    ok((asg.get(b.id) || 0) === b.assigned, `${tag} 公司 ${b.id} 派車數不符 ${b.assigned} vs ${asg.get(b.id) || 0}`);
    ok((pres.get(b.id) || 0) === b.present, `${tag} 公司 ${b.id} 到班數不符 ${b.present} vs ${pres.get(b.id) || 0}`);
    ok(b.present <= b.assigned && b.jobs <= JOB_MAX, `${tag} 職缺數不合理`);
  }
  for (const m of sim.buildings) {
    if (m.type !== 'market') continue;
    ok((asg.get(m.id) || 0) === m.assigned, `${tag} 夜市 ${m.id} 客人數不符 ${m.assigned} vs ${asg.get(m.id) || 0}`);
    ok((pres.get(m.id) || 0) === m.present && m.present <= sim.cap(m), `${tag} 夜市 ${m.id} 在逛人數不符`);
  }
}

// 1. 上下班：一間公司一間房子直線相連
{
  const s = new Sim({ empty: true, seed: 1, noGrow: true });
  s.area = { x0: 0, y0: 0, w: 36, h: 22 };
  const o = s.addBuilding('office', 0, 15, 10);
  const h = s.addBuilding('house', 0, 8, 10);
  for (let x = 8; x < 15; x++) ok(s.addEdge(s.idx(x, 10), s.idx(x + 1, 10)).ok, '直線鋪路');
  const run = (sec) => { for (let k = 0; k < sec * 60; k++) { s.step(1 / 60); if (s.choice) s.choose(0); } };
  run(MORNING_END - 0.5);
  ok(o.present === 2 && s.score === 2, `早上兩人準時到班（到班 ${o.present}，得分 ${s.score}）`);
  run(1);
  ok(o.overflow === 0, '全員到齊不扣分');
  run(EVENING - MORNING_END);
  ok(o.present === 2, '上班時間待在公司');
  run(NIGHT - EVENING);
  ok(h.cars.every((id) => s.cars[id].state === 'home'), '傍晚下班回到家');
  invariants(s, '直線');
  // 第二天照樣上班
  run(DAY_LEN);
  ok(s.score === 4, `第二天又準時到班（得分 ${s.score}）`);
  // 拆掉中間的路：去不了的車回家，紅圈開始累積
  const s2 = new Sim({ empty: true, seed: 1, noGrow: true });
  s2.area = { x0: 0, y0: 0, w: 36, h: 22 };
  const o2 = s2.addBuilding('office', 0, 15, 10); s2.addBuilding('house', 0, 8, 10);
  for (let x = 8; x < 15; x++) s2.addEdge(s2.idx(x, 10), s2.idx(x + 1, 10));
  for (let k = 0; k < 60 * 1.5; k++) s2.step(1 / 60);
  s2.eraseCell(s2.idx(11, 10));
  for (let k = 0; k < 60 * 12; k++) s2.step(1 / 60);
  invariants(s2, '拆路後');
  ok(s2.cars.every((c) => c.state === 'home'), `拆路後車都回家 ${s2.cars.map((c) => c.state)}`);
  ok(o2.overflow > 0, `9 點沒人到，紅圈變長（${o2.overflow.toFixed(2)}）`);
}

// 1a. 車位上限：6 個人只有 2 個車位會缺勤；加 2 個露天停車場就全員到齊
{
  const day = (lots) => {
    const s = new Sim({ empty: true, seed: 5, noGrow: true });
    s.area = { x0: 0, y0: 0, w: 36, h: 22 }; s.inv.road = 99; s.got.road = 99;
    const o = s.addBuilding('office', 0, 16, 10); o.jobs = 6;
    for (let k = 0; k < 3; k++) { s.addBuilding('house', 0, 8, 8 + k * 2); s.addEdge(s.idx(8, 8 + k * 2), s.idx(9, 8 + k * 2)); }
    for (let y = 8; y < 12; y++) s.addEdge(s.idx(9, y), s.idx(9, y + 1));
    for (let x = 9; x < 16; x++) s.addEdge(s.idx(x, 10), s.idx(x + 1, 10));
    if (lots) {
      ok(!s.placeLot(s.idx(5, 5)).ok, '停車場不能放在離公司很遠的地方');
      ok(s.placeLot(s.idx(16, 12)).ok && s.placeLot(s.idx(17, 12)).ok, '公司下面放 2 個露天停車場');
      ok(s.cap(o) === BASE_CAP + 2 * LOT_CAP, `車位變 ${BASE_CAP + 2 * LOT_CAP}（${s.cap(o)}）`);
      // 停車場也接路當第二個門口
      s.addEdge(s.idx(16, 12), s.idx(15, 12)); s.addEdge(s.idx(15, 12), s.idx(15, 11)); s.addEdge(s.idx(15, 11), s.idx(15, 10));
    }
    for (let k = 0; k < 60 * 8.9; k++) s.step(1 / 60);
    const r = { present: o.present, full: o.fullT != null };
    invariants(s, `車位${lots}`);
    if (lots) { // 拆掉一個停車場：退回道具、車位變少
      s.eraseCell(s.idx(17, 12));
      ok(s.inv.lot === 1 && s.cap(o) === BASE_CAP + LOT_CAP, '拆停車場退回道具');
      ok(!s.eraseCell(s.idx(16, 12)) || s.buildings.find((b) => b.type === 'lot' && !b.removed), '有接路的停車場：第一次只拆路');
      invariants(s, '拆停車場');
    }
    return r;
  };
  const a = day(false), b = day(true);
  ok(a.present === BASE_CAP && a.full, `只有 ${BASE_CAP} 車位：9 點前只停得下 ${BASE_CAP} 人（${a.present}），其他人卡在門口`);
  ok(b.present >= 5, `加停車場後 9 點前至少 5 人到（${b.present}）`);
  const s = new Sim({ empty: true, seed: 6, noGrow: true });
  s.area = { x0: 0, y0: 0, w: 36, h: 22 };
  const o = s.addBuilding('office', 0, 16, 10); s.inv.garage = 1; s.got.garage = 1;
  ok(!s.placeGarage(s.idx(3, 3)).ok && s.placeGarage(s.idx(17, 11)).ok && s.cap(o) === BASE_CAP + GARAGE_CAP, '室內停車場點公司加車位');
  invariants(s, '室內停車');
}

// 1b. 停車入口：只接一個門口時排隊，接兩個門口比較快
{
  const arrive = (gates) => {
    const s = new Sim({ empty: true, seed: 4, noGrow: true });
    s.area = { x0: 0, y0: 0, w: 36, h: 22 };
    const o = s.addBuilding('office', 0, 20, 10); o.jobs = 12; o.garage = 2; s.got.garage = 2;
    for (let k = 0; k < 6; k++) s.addBuilding('house', 0, 4 + k * 2, 6);
    s.inv.road = 99; s.got.road = 99;
    const line = (x0, y0, x1, y1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let k = 0; k < n; k++) s.addEdge(s.idx(x0 + Math.sign(x1 - x0) * k, y0 + Math.sign(y1 - y0) * k), s.idx(x0 + Math.sign(x1 - x0) * (k + 1), y0 + Math.sign(y1 - y0) * (k + 1))); };
    // 一個門口：6 間房子都走下面那條路；兩個門口：後 3 間改走上面那條路，從另一個門口進去
    line(4, 7, 19, 7); line(19, 7, 19, 10); line(19, 10, 20, 10);
    for (let k = 0; k < 6; k++) { const x = 4 + k * 2; if (gates > 1 && k >= 3) line(x, 6, x, 5); else line(x, 6, x, 7); }
    if (gates > 1) { line(10, 5, 24, 5); line(24, 5, 24, 11); line(24, 11, 21, 11); }
    for (let k = 0; k < 60 * 20; k++) s.step(1 / 60);
    invariants(s, `入口${gates}`);
    ok(o.present === 12, `入口${gates}：12 人都到班（${o.present}）`);
    return s.gateWait;
  };
  const one = arrive(1), two = arrive(2);
  ok(two < one * 0.8, `兩個門口排隊時間變少（全部車排隊合計 ${one.toFixed(1)} 秒 → ${two.toFixed(1)} 秒）`);
}

// 2. 十字路口兩方向交錯，不能永久卡死
{
  const s = new Sim({ empty: true, seed: 2, noGrow: true });
  s.inv.road = 99; s.got.road = 99;
  s.area = { x0: 0, y0: 0, w: 36, h: 22 };
  s.addBuilding('office', 0, 18, 10); s.addBuilding('house', 0, 8, 10); s.addBuilding('house', 0, 8, 12);
  s.addBuilding('office', 1, 14, 5); s.addBuilding('house', 1, 14, 15); s.addBuilding('house', 1, 16, 15);
  const line = (x0, y0, x1, y1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let k = 0; k < n; k++) s.addEdge(s.idx(x0 + Math.sign(x1 - x0) * k, y0 + Math.sign(y1 - y0) * k), s.idx(x0 + Math.sign(x1 - x0) * (k + 1), y0 + Math.sign(y1 - y0) * (k + 1))); };
  line(8, 10, 18, 10); line(8, 12, 9, 12); line(9, 12, 9, 10);
  line(14, 6, 14, 14); line(16, 15, 16, 14); line(16, 14, 14, 14); line(14, 14, 14, 15);
  const scores = [];
  for (let sec = 0; sec < 300; sec++) { for (let k = 0; k < 60; k++) s.step(1 / 60); if (sec % 60 === 59) scores.push(s.score); if (s.choice) s.choose(0); }
  ok(!s.over && s.missed === 0 && scores.every((v, i) => i === 0 || v > scores[i - 1]), `十字路口每天準時 ${scores.join(',')} 缺勤 ${s.missed}`);
  invariants(s, '十字');
}


// 2b. 紅綠燈：同一個十字路口加紅綠燈，兩方向都持續送達，燈號會切換
{
  const s = new Sim({ empty: true, seed: 2, noGrow: true });
  s.inv.road = 99; s.got.road = 99; s.inv.light = 1; s.got.light = 1;
  s.area = { x0: 0, y0: 0, w: 36, h: 22 };
  s.addBuilding('office', 0, 18, 10); s.addBuilding('house', 0, 8, 10); s.addBuilding('house', 0, 8, 12);
  s.addBuilding('office', 1, 14, 5); s.addBuilding('house', 1, 14, 15); s.addBuilding('house', 1, 16, 15);
  const line = (x0, y0, x1, y1) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let k = 0; k < n; k++) s.addEdge(s.idx(x0 + Math.sign(x1 - x0) * k, y0 + Math.sign(y1 - y0) * k), s.idx(x0 + Math.sign(x1 - x0) * (k + 1), y0 + Math.sign(y1 - y0) * (k + 1))); };
  line(8, 10, 18, 10); line(8, 12, 9, 12); line(9, 12, 9, 10);
  line(14, 6, 14, 14); line(16, 15, 16, 14); line(16, 14, 14, 14); line(14, 14, 14, 15);
  ok(!s.placeLight(s.idx(12, 10)).ok, '紅綠燈不能放在非路口');
  ok(s.placeLight(s.idx(14, 10)).ok, '紅綠燈放在十字路口');
  let switches = 0, ph = 0; const per = [0, 0];
  for (let k = 0; k < 300 * 60; k++) {
    s.step(1 / 60); if (s.choice) s.choose(0);
    const L = s.lights.get(s.idx(14, 10)); if (L.ph !== ph) { switches++; ph = L.ph; }
  }
  
  ok(!s.over && s.score >= 25 && s.missed === 0, `紅綠燈路口每天準時（${s.score} 分，缺勤 ${s.missed}）`);
  ok(switches > 5, `燈號有切換（${switches} 次）`);
  invariants(s, '紅綠燈');
  const before = s.inv.light;
  s.eraseCell(s.idx(14, 10)); s.step(1 / 60);
  ok(s.inv.light === before + 1 && !s.lights.size, '拆掉路口退回紅綠燈');
  invariants(s, '拆紅綠燈');
}

// 2c. 山與隧道
{
  const rows = Array.from({ length: 22 }, () => '.'.repeat(36).split(''));
  for (let y = 0; y < 22; y++) for (let x = 15; x < 19; x++) rows[y][x] = '^';
  const s = new Sim({ map: { name: '測試', rows: rows.map((r) => r.join('')) }, seed: 3 });
  ok(s.hasMount() && s.inv.tun === 1, '有山的地圖開局給 1 個隧道');
  s.area = { x0: 0, y0: 0, w: 36, h: 22 };
  ok(s.addEdge(s.idx(14, 5), s.idx(15, 5)).why === 'mount', '山上不能鋪路');
  ok(s.addTunnel(s.idx(14, 5), s.idx(19, 6)).why === 'tunline', '隧道要直線');
  ok(s.addTunnel(s.idx(13, 5), s.idx(19, 5)).why === 'tunline', '隧道中間要全是山');
  const r0 = s.inv.road;
  ok(s.addTunnel(s.idx(14, 5), s.idx(19, 5)).ok, '挖隧道');
  ok(s.inv.tun === 0 && s.inv.road === r0 - 2, '隧道花 1 個隧道＋兩端 2 格道路');
  invariants(s, '隧道');
  s.eraseCell(s.idx(19, 5));
  ok(s.inv.tun === 1 && s.inv.road === r0, '拆隧道全退回');
  invariants(s, '拆隧道');
}

// 4. 內建地圖：格式正確、機器人玩得起來
{
  const list = JSON.parse(readFileSync(new URL('../maps/index.json', import.meta.url), 'utf8'));
  ok(Array.isArray(list) && list.length, '地圖清單');
  for (const id of list) {
    const m = JSON.parse(readFileSync(new URL(`../maps/${id}.json`, import.meta.url), 'utf8'));
    const W = m.rows[0].length;
    ok(m.name && m.rows.every((r) => r.length === W && /^[.~^]+$/.test(r)), `地圖 ${id} 格式`);
    const s = new Sim({ map: m, seed: 7 });
    ok(s.buildings.length === 3, `地圖 ${id} 開局有 1 大樓 2 房子`);
    const r = botGame(s, 60 * 6);
    ok(r.day >= 8, `地圖 ${id} 機器人撐到第 8 天以上（${r.day}）`);
    invariants(s, `地圖 ${id}`);
  }
}

// 3. 機器人自動玩多局：不壞、對帳一致、看能撐幾週
{
  const weeks = [];
  for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
    const s = new Sim({ seed });
    let lastScore = 0;
    botGame(s, 60 * 30, (s, f) => {
      // 偶爾拆一格、拉高架，測重新找路
      if (f % 1200 === 600) {
        const roads = [...s.paid.keys()];
        if (roads.length) s.eraseCell(roads[(s.rand() * roads.length) | 0]);
        if (s.inv.hw && roads.length > 10) s.addHighway(roads[0], roads[roads.length - 1]);
      }
      if (f % 300 === 150 && fails < 20) { invariants(s, `seed${seed} t${s.t.toFixed(0)}`); ok(s.score >= lastScore, '分數不會倒退'); lastScore = s.score; }
    });
    weeks.push(`${seed}:第${s.day}天/${s.score}分 燈${s.lights.size} 隧${[...s.edges.values()].filter((e) => e.tun).length}${s.over ? '' : '(未結束)'}`);
  }
  console.log('機器人戰績', weeks.join('  '));
}

console.log(fails ? `失敗 ${fails} 項` : '全部通過');
process.exit(fails ? 1 : 0);
