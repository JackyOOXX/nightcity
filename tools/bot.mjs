// 自動鋪路機器人（測試與地圖檢查用）：
// 每棟還沒接上路網的建築，用最短格子路徑接到最近的道路或對應的同色建築；遇到山會試著挖直線隧道。
import { TUN_MAX } from '../js/sim.js';

export function autoBuild(sim) {
  for (const b of sim.buildings) {
    if (b.type === 'market' || b.type === 'lot') continue;
    if (b.type === 'house' && b.forOffice != null) { // 房子：每個人上班的公司都要走得到
      for (const oid of new Set(b.cars.map((id) => sim.cars[id].forOffice))) {
        const o = sim.buildings[oid], reach = sim._dijkstra(o.cells).dist;
        if (reach[b.cells[0]] < Infinity) continue;
        link(sim, b.cells, (i) => (sim.isRoad(i) && reach[i] < Infinity) || o.cells.includes(i), b.id);
      }
      continue;
    }
    if (b.cells.some((c) => sim.nb[c].size)) continue;
    // 房子：只接到「通得到同色公司」的路；公司：接到任何路或同色房子
    let reach = null;
    if (b.type === 'house') { // 接到「通得到最近那間同色公司」的路
      const offs = b.forOffice != null ? [sim.buildings[b.forOffice]] : sim.buildings.filter((o) => o.type === 'office' && o.color === b.color)
        .sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y));
      if (offs.length) reach = sim._dijkstra(offs[0].cells).dist;
    }
    const goal = (i) => (sim.isRoad(i) && (!reach || reach[i] < Infinity)) || (sim.bld[i] >= 0 && sim.bld[i] !== b.id
      && sim.buildings[sim.bld[i]].color === b.color && sim.buildings[sim.bld[i]].type !== b.type);
    link(sim, b.cells, goal, b.id);
  }
}

// 從 from 這些格子用最短格子路徑（必要時挖隧道）接到 goal 的格子
function link(sim, from, goal, self = -1) {
    const b = { cells: from, id: self };
    const prev = new Map(), how = new Map(), q = [...b.cells];
    for (const c of b.cells) prev.set(c, -1);
    let hit = -1;
    const visit = (u, v, tun) => {
      if (v < 0 || prev.has(v) || !sim.inArea(v)) return false;
      if (goal(v)) { prev.set(v, u); how.set(v, tun); hit = v; return true; }
      if (sim.bld[v] >= 0 || sim.mount[v]) return false;
      prev.set(v, u); how.set(v, tun); q.push(v);
      return false;
    };
    while (q.length && hit < 0) {
      const u = q.shift();
      const [x, y] = sim.xy(u);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (visit(u, sim.idx(x + dx, y + dy), false)) break;
        if (sim.inv.tun > 0 && sim.mount[sim.idx(x + dx, y + dy)]) { // 隧道：穿過整段山
          let k = 1;
          while (k <= TUN_MAX && sim.mount[sim.idx(x + dx * k, y + dy * k)]) k++;
          if (k <= TUN_MAX && visit(u, sim.idx(x + dx * k, y + dy * k), true)) break;
        }
      }
    }
    if (hit < 0) return false;
    const path = [hit];
    for (let v = prev.get(hit); v >= 0; v = prev.get(v)) path.push(v);
    for (let k = 0; k + 1 < path.length; k++) {
      const tun = how.get(path[k]);
      const r = tun ? sim.addTunnel(path[k], path[k + 1]) : sim.addEdge(path[k], path[k + 1]);
      if (!r.ok && r.why !== 'dup') break;
    }
  
    return true;
}

// 夜市：接到每個「客人上班的公司」走得到的路
export function linkMarkets(sim) {
  for (const m of sim.buildings) {
    if (m.type !== 'market') continue;
    const offs = new Set(sim.marketHouses(m).map((h) => sim.cars[h.cars[0]].forOffice).filter((x) => x != null));
    const mine = sim.officeCells(m);
    for (const oid of offs) {
      const o = sim.buildings[oid];
      const reach = sim._dijkstra(o.cells).dist;
      if (mine.some((c) => reach[c] < Infinity)) continue;
      link(sim, mine, (i) => (sim.isRoad(i) && reach[i] < Infinity) || o.cells.includes(i), m.id);
    }
  }
}

// 大公司多開門口：沒接路的那幾格，旁邊有路就接上，或隔一格平地接到路
export function addGates(sim, minJobs = 5) {
  for (const o of sim.buildings) {
    if (o.type !== 'office' || o.jobs < minJobs || !o.cells.some((c) => sim.nb[c].size)) continue;
    for (const c of o.cells) {
      if (sim.nb[c].size) continue;
      const [x, y] = sim.xy(c);
      let done = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = sim.idx(x + dx, y + dy);
        if (n < 0 || sim.bld[n] === o.id) continue;
        if (sim.isRoad(n)) { done = sim.addEdge(c, n).ok; }
        else if (sim.bld[n] < 0 && !sim.water[n] && !sim.mount[n] && !sim.nb[n].size) {
          const [nx, ny] = sim.xy(n);
          for (const [ex, ey] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const m = sim.idx(nx + ex, ny + ey);
            if (m >= 0 && sim.isRoad(m) && sim.inv.road >= 1 && sim.addEdge(c, n).ok) { done = sim.addEdge(n, m).ok || true; break; }
          }
        }
        if (done) break;
      }
    }
  }
}

// 車位不夠的公司：先蓋室內停車場，再在旁邊空地放露天停車場（優先貼著路的格子，順便接路）
export function addParking(sim) {
  for (const o of sim.buildings) {
    if (o.type !== 'office' && o.type !== 'market') continue;
    const need = o.type === 'office' ? o.jobs : Math.ceil(sim.marketHouses(o).length * 0.6);
    while (sim.cap(o) < need && sim.inv.garage > 0) sim.placeGarage(o.cells[0]);
    while (sim.cap(o) < need && sim.inv.lot > 0) {
      const cand = [];
      for (const c of sim.officeCells(o)) {
        const [x, y] = sim.xy(c);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = sim.idx(x + dx, y + dy);
          if (n < 0 || !sim.inArea(n) || sim.water[n] || sim.mount[n] || sim.bld[n] >= 0 || sim.nb[n].size) continue;
          const [nx, ny] = sim.xy(n);
          const road = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ex, ey]) => sim.idx(nx + ex, ny + ey)).find((m) => m >= 0 && sim.isRoad(m));
          cand.push([road ?? -1, n]);
        }
      }
      if (!cand.length) break;
      cand.sort((p, q) => (q[0] >= 0) - (p[0] >= 0));
      const [road, n] = cand[0];
      if (!sim.placeLot(n).ok) break;
      if (road >= 0) sim.addEdge(n, road);
    }
  }
}

// 把道具用掉：路口放紅綠燈、圓環
export function useItems(sim) {
  const inter = [...sim.paid.keys()].filter((i) => sim.nb[i].size >= 3 && !sim.rings.has(i) && !sim.lights.has(i));
  for (const i of inter) {
    if (sim.inv.light > 0) sim.placeLight(i);
    else if (sim.inv.ring > 0) sim.placeRing(i);
  }
}

// 補給挑選：沒橋先拿橋、沒隧道先拿隧道，其次紅綠燈、道路
export function pickChoice(sim) {
  const short = sim.buildings.some((o) => o.type === 'office' && sim.cap(o) < o.jobs + 1);
  const pref = [sim.inv.bridge < 2 && 'bridge', sim.inv.tun < 1 && 'tun', short && 'garage', short && 'lot', 'light', 'road', 'ring', 'hw', 'bridge', 'tun', 'lot', 'garage'].filter(Boolean);
  for (const k of pref) { const i = sim.choice.findIndex((o) => o.k === k); if (i >= 0) return i; }
  return 0;
}

// 讓機器人玩一局，回傳結果
export function botGame(sim, maxSec = 60 * 30, hook) {
  while (!sim.over && sim.t < maxSec) {
    if (sim.choice) sim.choose(pickChoice(sim));
    const f = Math.round(sim.t * 60);
    if (f % 30 === 0) { autoBuild(sim); linkMarkets(sim); useItems(sim); addGates(sim); addParking(sim); }
    if (hook) hook(sim, f);
    sim.step(1 / 60);
  }
  return { week: sim.week, day: sim.day, score: sim.score, late: sim.late, over: sim.over };
}
