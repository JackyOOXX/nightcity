// 夜城通勤：遊戲模擬（不碰畫面，node 也能跑）
// 格子地圖；玩家畫路（格子之間的邊），房子的車沿路開到同色大樓送達需求，再開回家。
export const COLORS = ['#ff5c8a', '#3fd0ff', '#ffc94a', '#6dff9e', '#c08cff'];
export const MARKET_COLOR = '#ff9a3c';                     // 夜市（不分顏色，誰都能去）
export const colorOf = (c) => (c < 0 ? MARKET_COLOR : COLORS[c]);
// 一天（遊戲秒數）：0 早上 6:00 出門 → 9 上班截止 9:00 → 20 下班 17:00（順路逛夜市）→ 30 夜市收攤 22:00 → 36 隔天
export const DAY_LEN = 36, MORNING_END = 9, EVENING = 20, NIGHT = 30;
export const WEEK_LEN = DAY_LEN * 2; // 每兩天補給一次
export const JOB_MAX = 12;           // 一間公司最多幾個職缺
const ENTRY_TIME = 0.75;             // 公司每個入口進一台車要幾秒（停車）
export const MIX = 0.4;              // 新房子第二個人在別色公司上班的機率
const MISS_W = 0.08;                 // 9 點還沒到的人，每人讓紅圈長多少
export const MARKET_FIRST = 5, MARKET_EVERY = 4; // 第幾天開第一個夜市、之後每幾天一個
export const MARKET_R = 7;           // 夜市商圈半徑（格）：這範圍內的住戶下班會來逛
export const MARKET_CAP = 6;         // 夜市自帶車位
const SHOP_TIME = 1.5;               // 逛夜市要幾秒
const MARKET_MISS_W = 0.04;          // 收攤時還沒來的客人，每人讓夜市紅圈長多少
export function clockOf(td) {
  const pts = [[0, 6], [MORNING_END, 9], [EVENING, 17], [NIGHT, 22], [DAY_LEN, 30]];
  let h = 6;
  for (let k = 1; k < pts.length; k++) if (td <= pts[k][0]) { const [t0, h0] = pts[k - 1], [t1, h1] = pts[k]; h = h0 + (h1 - h0) * (td - t0) / (t1 - t0); break; }
  h %= 24;
  return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
}
export function phaseOfDay(td) { return td < MORNING_END ? '上班尖峰' : td < EVENING ? '上班中' : td < NIGHT ? '下班・逛夜市' : '深夜'; }
const GAP = 0.5;                     // 同一車道前後車最小距離（格）
const SPEED = 2.2;                   // 一般道路車速（格/秒）
export const HW_MUL = 2.6;           // 高架道車速倍率
const GHOST_AFTER = 8;
const CROSS_SLOW = 0.45;             // 過路口減速
const STOP = 0.45;                   // 等路口時停在離路口中心多遠（停在路口前，不停在路口正中央）
const LOCK_UNTIL = 0.5;              // 開出路口多遠才算離開路口               // 卡住超過幾秒就穿過去（避免永久打結）
export const OPTIONS = { road: 12, bridge: 2, ring: 1, light: 2, hw: 1, tun: 1, lot: 3, garage: 1 };
export const SUPPLY_LOT = 2;          // 每次補給自動送的露天停車場
export const BASE_CAP = 3, LOT_CAP = 2, GARAGE_CAP = 6; // 公司自帶車位、每個露天停車場、每個室內停車場
export const TUN_MAX = 9;            // 隧道最長幾格

const DK = (a, b) => a * 4096 + b;   // 有向邊 key（格子數 < 4096）
const UK = (a, b) => (a < b ? DK(a, b) : DK(b, a));

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(k, v) {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

export class Sim {
  constructor(opt = {}) {
    this.map = opt.map || null;
    this.W = this.map ? this.map.rows[0].length : opt.W ?? 36;
    this.H = this.map ? this.map.rows.length : opt.H ?? 22;
    this.seed = opt.seed ?? ((Math.random() * 1e9) | 0);
    this.rand = mulberry32(this.seed);
    const N = this.W * this.H;
    this.water = new Uint8Array(N);
    this.mount = new Uint8Array(N);
    this.lights = new Map();                      // 路口 → 紅綠燈狀態
    this.bld = new Int16Array(N).fill(-1);       // 這格屬於哪棟建築
    this.nb = Array.from({ length: N }, () => new Map()); // 鄰格 → 邊
    this.edges = new Map();
    this.paid = new Map();                        // 路格 → 'road' | 'bridge'（拆掉時退回）
    this.rings = new Set();
    this.locks = new Map();                       // 路口 → 正在通過的車數
    this.occ = new Map();                         // 有向邊 → 上面的車
    this.buildings = []; this.cars = [];
    this.inv = { road: 30, bridge: 2, ring: 0, light: 0, hw: 0, tun: 0, lot: 2, garage: 0 };
    this.got = { ...this.inv };                   // 累計拿到多少（測試對帳用）
    this.t = 0; this.week = 1; this.day = 1; this.score = 0; this.late = 0; this.missed = 0; this.gateWait = 0;
    this.over = false; this.overBy = -1; this.noGrow = !!opt.noGrow;
    this.choice = null; this.events = []; this.dirty = false;
    this.nextOfficeDay = 3; this.officeSpawns = 0; this.colorsUsed = 1; this.nextMarketDay = MARKET_FIRST;
    this.shopped = 0;
    this.dispatchT = 0;
    this.center = this.map?.center || [this.W / 2, this.H / 2];
    this.area = this._areaFor(1);
    if (this.map) this._loadMap(this.map);
    else if (!opt.empty) this._genTerrain();
    if (this.mount.some((x) => x)) { this.inv.tun = 1; this.got.tun = 1; }
    if (!opt.empty) {
      const o = this._spawnOffice(0);
      this._spawnHouse(0, o); this._spawnHouse(0, o);
    }
  }

  // ---------- 格子 ----------
  idx(x, y) { return x < 0 || y < 0 || x >= this.W || y >= this.H ? -1 : y * this.W + x; }
  xy(i) { return [i % this.W, (i / this.W) | 0]; }
  inArea(i) {
    if (i < 0) return false;
    const [x, y] = this.xy(i), A = this.area;
    return x >= A.x0 && y >= A.y0 && x < A.x0 + A.w && y < A.y0 + A.h;
  }
  isRoad(i) { return i >= 0 && this.bld[i] < 0 && this.nb[i].size > 0; }
  _areaFor(week) {
    const w = Math.min(this.W, 14 + (week - 1) * 3), h = Math.min(this.H, 9 + (week - 1) * 2);
    const [cx, cy] = this.center;
    return { x0: Math.max(0, Math.min(this.W - w, Math.round(cx - w / 2))), y0: Math.max(0, Math.min(this.H - h, Math.round(cy - h / 2))), w, h };
  }
  hasWater() { return this.water.some((x) => x); }
  hasMount() { return this.mount.some((x) => x); }

  // 自訂地圖：rows 每格一個字元：. 平地  ~ 水  ^ 山
  _loadMap(m) {
    for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) {
      const ch = m.rows[y][x];
      if (ch === '~') this.water[y * this.W + x] = 1;
      else if (ch === '^') this.mount[y * this.W + x] = 1;
    }
  }

  _genTerrain() {
    this._genWater();
    const { W, H } = this, r = this.rand;
    const n = 2 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) { // 幾座山：隨機漫步長出來，避開正中央
      let x = Math.floor(r() * W), y = Math.floor(r() * H);
      const steps = 8 + Math.floor(r() * 14);
      for (let j = 0; j < steps; j++) {
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) {
          const i = this.idx(x + dx, y + dy);
          if (i < 0 || this.water[i]) continue;
          if (Math.abs(x + dx - W / 2) < 4 && Math.abs(y + dy - H / 2) < 3) continue;
          this.mount[i] = 1;
        }
        x = Math.max(0, Math.min(W - 1, x + Math.round(r() * 2 - 1)));
        y = Math.max(0, Math.min(H - 1, y + Math.round(r() * 2 - 1)));
      }
    }
  }
  _genWater() {
    const { W, H } = this, r = this.rand;
    let x = Math.floor(W * 0.22 + r() * W * 0.56);
    for (let y = 0; y < H; y++) {
      this.water[y * W + x] = 1;
      if (r() < 0.12 && x + 1 < W) this.water[y * W + x + 1] = 1;
      if (r() < 0.4) {
        const nx = Math.max(1, Math.min(W - 2, x + (r() < 0.5 ? -1 : 1)));
        this.water[y * W + nx] = 1; x = nx;
      }
    }
    if (r() < 0.6) { // 一座湖，放在一開始的範圍外
      const cx = Math.floor(r() * W), cy = Math.floor(r() * H), rx = 1.5 + r() * 1.5, ry = 1.2 + r();
      if (!this.inArea(this.idx(cx, cy))) {
        for (let y = 0; y < H; y++) for (let x2 = 0; x2 < W; x2++) {
          if (((x2 - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.water[y * W + x2] = 1;
        }
      }
    }
  }

  // ---------- 建築 ----------
  addBuilding(type, color, x, y) {
    const id = this.buildings.length;
    const big = type === 'office' || type === 'market';
    const cells = !big ? [this.idx(x, y)]
      : [this.idx(x, y), this.idx(x + 1, y), this.idx(x, y + 1), this.idx(x + 1, y + 1)];
    const b = { id, type, color, cells, x, y, born: this.t };
    if (type === 'office') Object.assign(b, { jobs: 2, assigned: 0, present: 0, overflow: 0, entry: new Map(), lots: [], garage: 0 });
    if (type === 'market') Object.assign(b, { want: 0, visits: 0, assigned: 0, present: 0, overflow: 0, entry: new Map(), lots: [], garage: 0 });
    for (const c of cells) this.bld[c] = id;
    this.buildings.push(b);
    if (type === 'house') {
      b.cars = [];
      for (let k = 0; k < 2; k++) {
        const car = { id: this.cars.length, home: id, color, state: 'home', path: null, i: 0, t: 0, target: -1, wait: 0, blocked: 0, lock: -1, onRoad: false, at: -1 };
        this.cars.push(car); b.cars.push(car.id);
      }
    }
    if (type === 'house') b.forMarket = this._nearMarket(b);
    if (type === 'market') for (const h of this.buildings) if (h.type === 'house') h.forMarket = this._nearMarket(h);
    if (type !== 'lot') this.events.push({ type: 'spawn', b: id });
    return b;
  }
  // 住戶的夜市：商圈半徑內最近的那個
  _nearMarket(h) {
    let best = -1, bd = MARKET_R + 1e-9;
    for (const m of this.buildings) {
      if (m.type !== 'market') continue;
      const d = Math.hypot(m.x + 0.5 - h.x, m.y + 0.5 - h.y);
      if (d <= bd) { bd = d; best = m.id; }
    }
    return best;
  }
  marketHouses(m) { return this.buildings.filter((h) => h.type === 'house' && h.forMarket === m.id); }
  _spawnMarket() { // 挑住戶最多的地方開夜市
    const r = this.rand, A = this.area;
    let best = null, bn = -1;
    for (let k = 0; k < 300; k++) {
      const x = A.x0 + ((r() * (A.w - 1)) | 0), y = A.y0 + ((r() * (A.h - 1)) | 0);
      if (!(this._freeCell(x, y) && this._freeCell(x + 1, y) && this._freeCell(x, y + 1) && this._freeCell(x + 1, y + 1))) continue;
      if (this.buildings.some((o) => (o.type === 'office' || o.type === 'market') && Math.hypot(o.x - x, o.y - y) < 4)) continue;
      let n = 0;
      for (const h of this.buildings) if (h.type === 'house' && Math.hypot(x + 0.5 - h.x, y + 0.5 - h.y) <= MARKET_R && h.forMarket < 0) n++;
      if (n > bn) { bn = n; best = [x, y]; }
    }
    return best && bn >= 2 ? this.addBuilding('market', -1, best[0], best[1]) : null;
  }
  _freeCell(x, y) {
    const i = this.idx(x, y);
    if (i < 0 || !this.inArea(i) || this.water[i] || this.mount[i] || this.bld[i] >= 0 || this.nb[i].size) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = this.idx(x + dx, y + dy);
      if (j >= 0 && this.bld[j] >= 0) return false;
    }
    return true;
  }
  _spawnHouse(color, near = null) {
    const r = this.rand, A = this.area;
    const offs = near ? [near] : this.buildings.filter((b) => b.type === 'office' && b.color === color);
    // 公司走得到（不過河、不翻山）的平地
    const land = new Set();
    if (near) {
      const q = [...near.cells];
      for (const c of q) land.add(c);
      while (q.length) {
        const u = q.pop(), [x, y] = this.xy(u);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const v = this.idx(x + dx, y + dy);
          if (v < 0 || land.has(v) || !this.inArea(v) || this.water[v] || this.mount[v]) continue;
          land.add(v); q.push(v);
        }
      }
    }
    for (let k = 0; k < 300; k++) {
      let x, y;
      if (offs.length && k < 200) {
        const o = offs[(r() * offs.length) | 0], ang = r() * Math.PI * 2, d = 2.5 + r() * 5;
        x = Math.round(o.x + 0.5 + Math.cos(ang) * d); y = Math.round(o.y + 0.5 + Math.sin(ang) * d);
      } else { x = A.x0 + ((r() * A.w) | 0); y = A.y0 + ((r() * A.h) | 0); }
      if (near && k < 150 && !land.has(this.idx(x, y))) continue; // 先找同一岸
      if (this._freeCell(x, y)) {
        const h = this.addBuilding('house', color, x, y);
        if (near) {
          h.forOffice = near.id;
          for (const cid of h.cars) this.cars[cid].forOffice = near.id;
          // 第二個人可能在附近別色的公司上班（一戶人家不一定在同一個地方工作）
          const others = this.buildings.filter((o) => o.type === 'office' && o.color !== color && Math.hypot(o.x - x, o.y - y) < 12);
          if (others.length && r() < MIX) {
            const o2 = others[(r() * others.length) | 0], c2 = this.cars[h.cars[1]];
            c2.color = o2.color; c2.forOffice = o2.id;
          }
        }
        return h;
      }
    }
    return null;
  }
  _spawnOffice(color) {
    const r = this.rand, A = this.area;
    const offs = this.buildings.filter((b) => b.type === 'office');
    for (let k = 0; k < 400; k++) {
      const x = A.x0 + ((r() * (A.w - 1)) | 0), y = A.y0 + ((r() * (A.h - 1)) | 0);
      if (!(this._freeCell(x, y) && this._freeCell(x + 1, y) && this._freeCell(x, y + 1) && this._freeCell(x + 1, y + 1))) continue;
      if (k < 300 && offs.some((o) => Math.hypot(o.x - x, o.y - y) < 5)) continue;
      return this.addBuilding('office', color, x, y);
    }
    return null;
  }
  _newOffice() {
    this.officeSpawns++;
    const fresh = this.colorsUsed < COLORS.length && this.officeSpawns % 2 === 1;
    const color = fresh ? this.colorsUsed : (this.rand() * this.colorsUsed) | 0;
    if (!this._spawnOffice(color)) return;
    if (fresh) this.colorsUsed++;
    this._fillHouses(this.buildings[this.buildings.length - 1]);
  }
  // 職缺比住在這區的人多，就長出新房子（每間 2 人）
  // 每間公司有自己的住戶（房子記住 forOffice）：人數至少比職缺多 1，新房子蓋在公司附近
  _people(o) { let n = 0; for (const c of this.cars) if (c.forOffice === o.id) n++; return n; }
  _fillHouses(o, max = 3) {
    for (let k = 0; k < max && this._people(o) < o.jobs + 1; k++) if (!this._spawnHouse(o.color, o)) break;
  }
  get td() { return this.t - (this.day - 1) * DAY_LEN; }

  // ---------- 道路 ----------
  canEdge(a, b) {
    if (a === b || a < 0 || b < 0) return { ok: false };
    if (!this.inArea(a) || !this.inArea(b)) return { ok: false, why: 'area' };
    const [ax, ay] = this.xy(a), [bx, by] = this.xy(b), dx = bx - ax, dy = by - ay;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) return { ok: false };
    if (this.nb[a].has(b)) return { ok: false, why: 'dup' };
    if (this.bld[a] >= 0 && this.bld[b] >= 0) return { ok: false, why: 'bld' };
    if (this.mount[a] || this.mount[b]) return { ok: false, why: 'mount' };
    if (dx && dy) { // 斜線不能和另一條斜線交叉
      const ce = this.nb[this.idx(bx, ay)].get(this.idx(ax, by));
      if (ce && !ce.hw) return { ok: false, why: 'cross' };
    }
    const need = { road: 0, bridge: 0 };
    for (const x of [a, b]) if (this.bld[x] < 0 && this.nb[x].size === 0) need[this.water[x] ? 'bridge' : 'road']++;
    if (need.bridge > this.inv.bridge) return { ok: false, why: 'bridge', need };
    if (need.road > this.inv.road) return { ok: false, why: 'road', need };
    return { ok: true, need };
  }
  addEdge(a, b) {
    const r = this.canEdge(a, b);
    if (!r.ok) return r;
    for (const x of [a, b]) {
      if (this.bld[x] < 0 && this.nb[x].size === 0) {
        const k = this.water[x] ? 'bridge' : 'road';
        this.paid.set(x, k); this.inv[k]--;
      }
    }
    const [ax, ay] = this.xy(a), [bx, by] = this.xy(b);
    this._link({ a, b, len: ax !== bx && ay !== by ? Math.SQRT2 : 1, hw: false });
    return r;
  }
  // 高架道、隧道的端點：建築、道路，或空的平地（自動花 1 格道路）
  _endOk(x) { return this.bld[x] >= 0 || this.nb[x].size > 0 || (!this.water[x] && !this.mount[x]); }
  _special(a, b, kind) {
    if (this.inv[kind] <= 0) return { ok: false, why: kind };
    if (a < 0 || b < 0 || a === b || !this.inArea(a) || !this.inArea(b)) return { ok: false, why: 'area' };
    if (!this._endOk(a) || !this._endOk(b)) return { ok: false, why: 'end' };
    if (this.bld[a] >= 0 && this.bld[b] >= 0) return { ok: false, why: 'bld' };
    if (this.nb[a].has(b)) return { ok: false, why: 'dup' };
    const [ax, ay] = this.xy(a), [bx, by] = this.xy(b), len = Math.hypot(bx - ax, by - ay);
    if (kind === 'hw' && len < 2.5) return { ok: false, why: 'short' };
    if (kind === 'tun') {
      const dx = bx - ax, dy = by - ay, n = Math.max(Math.abs(dx), Math.abs(dy));
      if (dx && dy && Math.abs(dx) !== Math.abs(dy)) return { ok: false, why: 'tunline' };
      if (n > TUN_MAX) return { ok: false, why: 'tunlong' };
      if (n < 2) return { ok: false, why: 'tunline' };
      for (let k = 1; k < n; k++) if (!this.mount[this.idx(ax + Math.sign(dx) * k, ay + Math.sign(dy) * k)]) return { ok: false, why: 'tunline' };
    }
    const fresh = [a, b].filter((x) => this.bld[x] < 0 && this.nb[x].size === 0);
    if (fresh.length > this.inv.road) return { ok: false, why: 'road' };
    for (const x of fresh) { this.paid.set(x, 'road'); this.inv.road--; }
    this.inv[kind]--;
    this._link({ a, b, len, hw: kind === 'hw', tun: kind === 'tun' });
    return { ok: true };
  }
  addHighway(a, b) { return this._special(a, b, 'hw'); }
  addTunnel(a, b) { return this._special(a, b, 'tun'); }
  _link(e) {
    this.edges.set(UK(e.a, e.b), e);
    this.nb[e.a].set(e.b, e); this.nb[e.b].set(e.a, e);
    this.dirty = true;
  }
  _removeEdge(e) {
    this.edges.delete(UK(e.a, e.b));
    this.nb[e.a].delete(e.b); this.nb[e.b].delete(e.a);
    if (e.hw) this.inv.hw++;
    if (e.tun) this.inv.tun++;
    for (const x of [e.a, e.b]) {
      if (this.bld[x] < 0 && this.nb[x].size === 0) {
        const p = this.paid.get(x);
        if (p) { this.inv[p]++; this.paid.delete(x); }
        if (this.rings.delete(x)) this.inv.ring++;
        if (this.lights.delete(x)) this.inv.light++;
      }
    }
    this.dirty = true;
  }
  // ---------- 停車 ----------
  baseCap(o) { return o.type === 'market' ? MARKET_CAP : BASE_CAP; }
  cap(o) { return this.baseCap(o) + o.lots.length * LOT_CAP + o.garage * GARAGE_CAP; }
  // 公司所有格子（本體＋露天停車場），每個有接路的格子都是門口
  officeCells(o) { return [...o.cells, ...o.lots.map((id) => this.buildings[id].cells[0])]; }
  lotOwner(i) { // 這格旁邊（上下左右）是哪間公司或它的停車場
    const [x, y] = this.xy(i);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = this.idx(x + dx, y + dy);
      if (j < 0 || this.bld[j] < 0) continue;
      const b = this.buildings[this.bld[j]];
      if (b.type === 'office' || b.type === 'market') return b;
      if (b.type === 'lot') return this.buildings[b.owner];
    }
    return null;
  }
  placeLot(i) {
    if (this.inv.lot <= 0) return { ok: false, why: 'lot' };
    if (i < 0 || !this.inArea(i) || this.water[i] || this.mount[i] || this.bld[i] >= 0 || this.nb[i].size) return { ok: false, why: 'lotpos' };
    const o = this.lotOwner(i);
    if (!o) return { ok: false, why: 'lotpos' };
    const [x, y] = this.xy(i);
    const lot = this.addBuilding('lot', o.color, x, y);
    lot.owner = o.id; o.lots.push(lot.id);
    this.inv.lot--;
    return { ok: true };
  }
  placeGarage(i) {
    if (this.inv.garage <= 0) return { ok: false, why: 'garage' };
    const b = i >= 0 && this.bld[i] >= 0 ? this.buildings[this.bld[i]] : null;
    const o = b && (b.type === 'office' || b.type === 'market' ? b : b.type === 'lot' ? this.buildings[b.owner] : null);
    if (!o) return { ok: false, why: 'notoffice' };
    o.garage++; this.inv.garage--;
    return { ok: true };
  }
  _removeLot(lot) {
    const o = this.buildings[lot.owner], c = lot.cells[0];
    this.bld[c] = -1; lot.removed = true;
    o.lots = o.lots.filter((id) => id !== lot.id);
    this.inv.lot++;
    for (const car of this.cars) if (car.at === c) car.at = o.cells[0]; // 停在這裡的車移到公司本體
    this.dirty = true;
  }

  eraseCell(i) {
    if (i >= 0 && !this.nb[i].size && this.bld[i] >= 0 && this.buildings[this.bld[i]].type === 'lot') { this._removeLot(this.buildings[this.bld[i]]); return true; }
    if (i < 0 || !this.nb[i].size) return false;
    for (const e of [...this.nb[i].values()]) this._removeEdge(e);
    return true;
  }
  placeRing(i) {
    if (this.inv.ring <= 0) return { ok: false, why: 'ring' };
    if (!this.isRoad(i) || this.rings.has(i) || this.lights.has(i)) return { ok: false, why: 'notroad' };
    this.rings.add(i); this.inv.ring--;
    return { ok: true };
  }
  placeLight(i) {
    if (this.inv.light <= 0) return { ok: false, why: 'light' };
    if (!this.isRoad(i) || this.rings.has(i) || this.lights.has(i)) return { ok: false, why: 'notroad' };
    if (this.nb[i].size < 3) return { ok: false, why: 'notinter' };
    this.lights.set(i, { ph: 0, t: 0, pending: false, want: [false, false] });
    this.inv.light--;
    return { ok: true };
  }
  // 進路口的方向：0＝橫向，1＝直向（紅綠燈分兩組輪流放行）
  phaseOf(a, b) {
    const [ax, ay] = this.xy(a), [bx, by] = this.xy(b), dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
    return dx > dy ? 0 : dy > dx ? 1 : (bx - ax) * (by - ay) > 0 ? 0 : 1;
  }
  choose(k) {
    if (!this.choice) return;
    const o = this.choice[k];
    if (!o) return;
    this.inv[o.k] += o.n; this.got[o.k] += o.n;
    this.choice = null;
  }

  // ---------- 路徑 ----------
  _dijkstra(starts) {
    const N = this.W * this.H, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    const h = new Heap(), isStart = new Set(starts);
    for (const s of starts) { dist[s] = 0; h.push(0, s); }
    while (h.size) {
      const [d, u] = h.pop();
      if (d > dist[u]) continue;
      if (this.bld[u] >= 0 && !isStart.has(u)) continue; // 建築只能當終點，不能穿過
      for (const [v, e] of this.nb[u]) {
        const nd = d + e.len / (e.hw ? HW_MUL : 1);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; h.push(nd, v); }
      }
    }
    return { dist, prev };
  }
  _trace(prev, v) { const out = [v]; while (prev[v] >= 0) { v = prev[v]; out.push(v); } return out; }
  route(from, goals) {
    const { dist, prev } = this._dijkstra(goals);
    return dist[from] === Infinity ? null : this._trace(prev, from);
  }

  // ---------- 每一步 ----------
  step(dt) {
    if (this.over || this.choice) return;
    this.t += dt;
    if (this.dirty) { this.dirty = false; this._reroute(); }
    if (this.t >= this.week * WEEK_LEN) {
      this.week++;
      this.area = this._areaFor(this.week);
      this.inv.road += OPTIONS.road; this.got.road += OPTIONS.road;
      this.inv.lot += SUPPLY_LOT; this.got.lot += SUPPLY_LOT;
      const pool = Object.keys(OPTIONS).filter((k) => k !== 'road' && (k !== 'bridge' || this.hasWater()) && (k !== 'tun' || this.hasMount()));
      pool.push('road');
      const a = pool.splice((this.rand() * pool.length) | 0, 1)[0], b = pool[(this.rand() * pool.length) | 0];
      this.choice = [{ k: a, n: OPTIONS[a] }, { k: b, n: OPTIONS[b] }];
      this.events.push({ type: 'week', week: this.week });
      return;
    }
    const day = Math.floor(this.t / DAY_LEN) + 1;
    if (day !== this.day) { this.day = day; this._newDay(); }
    const td = this.td, prev = td - dt;
    if (prev < MORNING_END && td >= MORNING_END && this._deadline()) return;
    if (prev < EVENING && td >= EVENING) this._evening();
    if (prev < NIGHT && td >= NIGHT && this._marketClose()) return;
    this.dispatchT -= dt;
    if (this.dispatchT <= 0) { this.dispatchT = 0.3; this._dispatch(); }
    for (const [n, L] of this.lights) { // 紅綠燈：另一方向有人等、且已綠燈 2 秒 → 先清空路口再換
      L.t += dt;
      if (!L.pending && L.t >= 2 && L.want[1 - L.ph]) L.pending = true;
      if (L.pending && !(this.locks.get(n) > 0)) { L.ph = 1 - L.ph; L.t = 0; L.pending = false; }
      L.want = [false, false];
    }
    this.occ.clear();
    for (const c of this.cars) if (c.onRoad) this._occAdd(c);
    for (const c of this.cars) this._moveCar(c, dt);
  }

  _occAdd(c) {
    const k = DK(c.path[c.i], c.path[c.i + 1]);
    let l = this.occ.get(k);
    if (!l) this.occ.set(k, (l = []));
    l.push(c);
  }
  _occDel(c) {
    if (!c.onRoad) return;
    const l = this.occ.get(DK(c.path[c.i], c.path[c.i + 1]));
    if (l) { const j = l.indexOf(c); if (j >= 0) l.splice(j, 1); }
  }
  _release(c) {
    if (c.lock < 0) return;
    this.locks.set(c.lock, (this.locks.get(c.lock) || 1) - 1);
    c.lock = -1;
  }
  _sendHome(c) {
    this._release(c); this._occDel(c);
    if (c.target >= 0) { const o = this.buildings[c.target]; o.assigned = Math.max(0, o.assigned - 1); }
    Object.assign(c, { state: 'home', wait: 0, onRoad: false, path: null, target: -1, at: -1, t: 0, i: 0, blocked: 0 });
  }

  // 新的一天：職缺增加、補房子、偶爾開新公司
  _newDay() {
    this.events.push({ type: 'day', day: this.day });
    if (this.noGrow) return;
    // 每間公司多 1 個職缺；先蓋好同色房子，蓋不下就不加（缺人不能是因為根本沒人住）
    for (const o of this.buildings) {
      if (o.type !== 'office' || o.jobs >= JOB_MAX) continue;
      o.jobs++;
      this._fillHouses(o);
      if (this._people(o) < o.jobs) o.jobs--;
    }
    if (this.day >= this.nextOfficeDay) { this.nextOfficeDay = this.day + 2; this._newOffice(); }
    if (this.day >= this.nextMarketDay) { this.nextMarketDay = this.day + (this._spawnMarket() ? MARKET_EVERY : 1); }
  }
  // 9 點：還沒到公司的人算缺勤，紅圈變長；全員到齊紅圈會消一些
  _deadline() {
    const dayStart = (this.day - 1) * DAY_LEN;
    for (const o of this.buildings) {
      if (o.type !== 'office' || o.born > dayStart) continue;
      const miss = o.jobs - o.present;
      if (miss > 0) { o.overflow += miss * MISS_W; this.missed += miss; this.events.push({ type: 'miss', b: o.id, n: miss }); }
      else o.overflow = Math.max(0, o.overflow - 0.2);
      if (o.overflow >= 1) { this.over = true; this.overBy = o.id; this.events.push({ type: 'over', b: o.id }); return true; }
    }
    return false;
  }
  // 17 點：上班的人陸續下班
  // 商圈內的住戶，每戶第一台車下班後順路去逛夜市
  _evening() {
    const dayStart = (this.day - 1) * DAY_LEN;
    for (const m of this.buildings) if (m.type === 'market') { m.want = 0; m.visits = 0; }
    for (const c of this.cars) {
      if (c.state !== 'work') continue;
      c.leaving = true; c.wait = this.rand() * 3; c.shop = -1;
      const h = this.buildings[c.home], m = h.forMarket >= 0 ? this.buildings[h.forMarket] : null;
      if (m && m.born <= dayStart && h.cars[0] === c.id) { c.shop = m.id; m.want++; }
    }
  }
  // 22 點夜市收攤：沒來的客人讓紅圈變長；客人都到了紅圈會消一些
  _marketClose() {
    for (const m of this.buildings) {
      if (m.type !== 'market' || !m.want) continue;
      const miss = m.want - m.visits;
      if (miss > 0) { m.overflow += miss * MARKET_MISS_W; this.events.push({ type: 'miss', b: m.id, n: miss }); }
      else m.overflow = Math.max(0, m.overflow - 0.2);
      if (m.overflow >= 1) { this.over = true; this.overBy = m.id; this.events.push({ type: 'over', b: m.id }); return true; }
    }
    return false;
  }

  _dispatch() {
    if (this.td >= EVENING) return;
    const offs = this.buildings.filter((b) => b.type === 'office' && b.jobs > b.assigned)
      .sort((p, q) => (q.jobs - q.assigned) - (p.jobs - p.assigned));
    for (const o of offs) {
      // 每個門口各算一次距離；派車時加上門口排隊的時間，車會自己分散到不同門口
      const gates = this.officeCells(o).filter((c) => this.nb[c].size).map((c) => ({ c, ...this._dijkstra([c]), q: 0 }));
      if (!gates.length) continue;
      for (const c of this.cars) if (c.state === 'go' && c.target === o.id) { const g = gates.find((x) => x.c === c.path[c.path.length - 1]); if (g) g.q++; }
      const cand = [];
      for (const h of this.buildings) {
        if (h.type !== 'house' || !h.cars.some((cid) => this.cars[cid].color === o.color)) continue;
        const hc = h.cells[0];
        if (!gates.some((g) => g.dist[hc] < Infinity)) continue;
        for (const cid of h.cars) if (this.cars[cid].state === 'home' && this.cars[cid].color === o.color) cand.push([Math.min(...gates.map((g) => g.dist[hc])), this.cars[cid]]);
      }
      cand.sort((p, q) => p[0] - q[0]);
      let need = o.jobs - o.assigned;
      const rush = this.td < 3;
      for (const [, c] of cand) {
        if (need <= 0) break;
        const hc = this.buildings[c.home].cells[0];
        let best = null, bc = Infinity;
        for (const g of gates) { const cost = g.dist[hc] + g.q * ENTRY_TIME * SPEED; if (cost < bc) { bc = cost; best = g; } }
        best.q++;
        Object.assign(c, { state: 'go', path: this._trace(best.prev, hc), i: 0, t: 0, pass: false, onRoad: false, target: o.id, blocked: 0, wait: rush ? this.rand() * 2.5 : 0 });
        o.assigned++; need--;
      }
    }
  }

  // 道路改了：每台車從下一個路點重新找路
  _reroute() {
    for (const c of this.cars) {
      if (c.state !== 'go' && c.state !== 'back') continue;
      const a = c.path[c.i], b = c.path[c.i + 1];
      if (!this.nb[a].has(b)) { this._sendHome(c); continue; }
      const home = this.buildings[c.home].cells;
      let r = this.route(b, c.state === 'go' ? this.officeCells(this.buildings[c.target]) : home);
      if (!r && c.state === 'go') {
        const o = this.buildings[c.target]; o.assigned = Math.max(0, o.assigned - 1);
        c.state = 'back'; c.target = -1;
        r = this.route(b, home);
      }
      if (!r) { this._sendHome(c); continue; }
      if (c.pass && r[1] !== c.path[c.i + 2]) { c.pass = false; if (c.lock === b) this._release(c); }
      c.path = [a, ...r]; c.i = 0;
    }
  }

  _moveCar(c, dt) {
    if (c.state === 'home') return;
    if (c.state === 'work') { // 在公司上班；下班時間到了才出來
      if (!c.leaving) return;
      c.wait -= dt;
      if (c.wait > 0) return;
      const m = c.shop >= 0 ? this.buildings[c.shop] : null;
      const rm = m && this.route(c.at, this.officeCells(m));
      const r = rm && rm.length >= 2 ? rm : this.route(c.at, this.buildings[c.home].cells);
      if (!r || r.length < 2) { c.wait = 1; return; }
      const o = this.buildings[c.target];
      o.present--; o.assigned--;
      c.shop = -1;
      if (r === rm) { m.assigned++; Object.assign(c, { state: 'go', path: r, i: 0, t: 0, onRoad: false, blocked: 0, target: m.id, leaving: false, pass: false }); }
      else Object.assign(c, { state: 'back', path: r, i: 0, t: 0, onRoad: false, blocked: 0, target: -1, leaving: false, pass: false });
      return;
    }
    if (c.state === 'shop') { // 在夜市逛街，逛完回家
      c.wait -= dt;
      if (c.wait > 0) return;
      const r = this.route(c.at, this.buildings[c.home].cells);
      if (!r || r.length < 2) { c.wait = 1; return; }
      const m = this.buildings[c.target];
      m.present--; m.assigned--;
      Object.assign(c, { state: 'back', path: r, i: 0, t: 0, onRoad: false, blocked: 0, target: -1, pass: false });
      return;
    }
    if (c.wait > 0) { c.wait -= dt; return; } // 錯開出門時間
    const ghost = c.blocked > GHOST_AFTER;
    if (!c.onRoad) { // 等著從建築開出來
      const a = c.path[0], b = c.path[1];
      if (!this.nb[a].has(b)) { this.dirty = true; return; }
      const l = this.occ.get(DK(a, b));
      if (!ghost && l && l.some((o) => o.t < GAP)) { c.blocked += dt; return; }
      c.onRoad = true; c.i = 0; c.t = 0; c.blocked = 0; c.pass = false;
      this._occAdd(c);
      return;
    }
    const a = c.path[c.i], b = c.path[c.i + 1], e = this.nb[a].get(b);
    if (!e) { this._sendHome(c); return; }
    const last = c.i + 2 >= c.path.length;
    // 還沒輪到過路口：最多開到路口前 STOP 停下
    let lim = last || c.pass ? e.len : Math.max(0, e.len - STOP);
    const list = this.occ.get(DK(a, b));
    if (!ghost && list) {
      for (const o of list) if (o !== c && (o.t > c.t || (o.t === c.t && o.id < c.id))) lim = Math.min(lim, o.t - GAP);
    }
    const before = c.t;
    // 正在過路口（沒有紅綠燈）且要轉彎就減速；有紅綠燈的綠燈方向照常速度
    const slow = c.lock >= 0 && c.lock === a && c.turn && !this.lights.has(c.lock) ? CROSS_SLOW : 1;
    c.t = Math.max(c.t, Math.min(c.t + SPEED * (e.hw ? HW_MUL : 1) * slow * dt, lim));
    if (c.lock >= 0 && c.lock === a && c.t >= (c.turn ? LOCK_UNTIL : 0.2)) this._release(c);
    if (!last && !c.pass && c.t >= e.len - STOP - 1e-9) { // 到路口前：問能不能進
      const d = c.path[c.i + 2];
      if (!this.nb[b].has(d)) { this.dirty = true; c.blocked += dt; return; }
      const inter = this.nb[b].size >= 3;
      let ok = true;
      if (!ghost) {
        const l2 = this.occ.get(DK(b, d));
        if (l2 && l2.some((o) => o.t < GAP)) ok = false;
        else if (inter) {
          const L = this.lights.get(b), held = this.locks.get(b) || 0;
          if (L) {
            const ph = this.phaseOf(a, b);
            if (L.pending || L.ph !== ph) { L.want[ph] = true; ok = false; } else if (held >= 2) ok = false;
          } else if (held >= (this.rings.has(b) ? 3 : 1)) ok = false;
        }
      }
      if (!ok) { c.blocked = c.t - before > 1e-5 ? 0 : c.blocked + dt; return; }
      c.pass = true; c.blocked = 0;
      if (inter) {
        this._release(c); // 上一個路口早就開出來了
        c.lock = b; this.locks.set(b, (this.locks.get(b) || 0) + 1);
        const [ax, ay] = this.xy(a), [bx, by] = this.xy(b), [dx, dy] = this.xy(d);
        c.turn = (bx - ax) * (dy - by) - (by - ay) * (dx - bx) !== 0; // 轉彎才減速
      }
    }
    if (c.t >= e.len - 1e-9) {
      c.t = e.len;
      if (last) {
        if (c.state === 'go' && !this._enter(c)) { c.blocked += dt; this.gateWait += dt; return; } // 停車場入口在忙，排隊
        this._arrive(c); return;
      }
      const d = c.path[c.i + 2];
      if (!this.nb[b].has(d)) { this.dirty = true; c.blocked += dt; return; }
      const l2 = this.occ.get(DK(b, d));
      if (!ghost && l2 && l2.some((o) => o.t < GAP)) { c.blocked += dt; return; } // 前面剛好有車，在路口裡等一下
      this._occDel(c);
      c.i++; c.t = 0; c.blocked = 0; c.pass = false;
      this._occAdd(c);
      return;
    }
    c.blocked = c.t - before > 1e-5 ? 0 : c.blocked + dt;
  }

  _enter(c) {
    const o = this.buildings[c.target], cell = c.path[c.path.length - 1];
    if (o.type === 'office' && this.td >= EVENING) return true;
    if (o.present >= this.cap(o)) { o.fullT = this.t; return false; } // 車位滿了，在門口等
    if (this.t < (o.entry.get(cell) || 0)) return false;
    o.entry.set(cell, this.t + ENTRY_TIME);
    return true;
  }
  _arrive(c) {
    this._release(c); this._occDel(c);
    c.onRoad = false;
    const last = c.path[c.path.length - 1];
    if (c.state === 'go' && this.buildings[c.target].type === 'market') {
      const m = this.buildings[c.target];
      m.present++;
      if (this.td >= EVENING && this.td < NIGHT) { m.visits++; this.score++; this.shopped++; this.events.push({ type: 'deliver', cell: last, color: c.color }); }
      Object.assign(c, { state: 'shop', at: last, wait: SHOP_TIME });
    } else if (c.state === 'go') {
      const o = this.buildings[c.target], td = this.td;
      o.present++;
      if (td < MORNING_END) { this.score++; this.events.push({ type: 'deliver', cell: last, color: c.color }); }
      else { this.late++; this.events.push({ type: 'late', cell: last, color: c.color }); }
      Object.assign(c, { state: 'work', at: last, leaving: td >= EVENING, wait: 0 });
    } else {
      Object.assign(c, { state: 'home', path: null, at: -1, t: 0, i: 0 });
    }
  }
}
