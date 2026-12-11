import { Sim, COLORS, colorOf, MARKET_R, MARKET_FIRST, OPTIONS, SUPPLY_LOT, DAY_LEN, MORNING_END, EVENING, NIGHT, clockOf, phaseOfDay } from './sim.js';
import { draw } from './render.js';
import * as snd from './sound.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
let sim = null, speed = 1, paused = true, tool = 'road', hwStart = -1, hover = -1, drag = null;
let maps = [], mapId = localStorage.getItem('nc-map') || 'random';
let fx = [], best = 0, warnT = 0, toastT = 0;
const cam = { x: 0, y: 0, w: 1, h: 1, ready: false };
let view = { s: 20, ox: 0, oy: 0 };

const ITEM = {
  road: { name: '道路', desc: '多鋪一些路' },
  bridge: { name: '橋', desc: '畫路經過河面時自動使用' },
  ring: { name: '圓環', desc: '放在路口，可同時讓 3 台車通過' },
  light: { name: '紅綠燈', desc: '放在路口，橫向直向輪流放行，綠燈的車不用減速' },
  hw: { name: '高架道', desc: '連接兩個點，跨越地形、車速快很多' },
  tun: { name: '隧道', desc: '直線穿過山，最長 9 格' },
  lot: { name: '露天停車場', desc: '放在公司旁的空地，每個 2 個車位，也能接路當門口' },
  garage: { name: '室內停車場', desc: '點公司蓋上去，多 6 個車位、不佔地' },
};

// ---------- 版面 ----------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

function updateCam(dt) {
  const A = sim.area, pad = 0.6;
  const t = { x: A.x0 - pad, y: A.y0 - pad, w: A.w + pad * 2, h: A.h + pad * 2 };
  const k = cam.ready ? Math.min(1, dt * 2.5) : 1;
  for (const key of ['x', 'y', 'w', 'h']) cam[key] += (t[key] - cam[key]) * k;
  cam.ready = true;
  const top = 60, bottom = innerHeight - $('tools').getBoundingClientRect().top + 8;
  const aw = innerWidth - 12, ah = Math.max(80, innerHeight - top - bottom);
  const s = Math.min(aw / cam.w, ah / cam.h);
  view = { s, ox: (innerWidth - cam.w * s) / 2 - cam.x * s, oy: top + (ah - cam.h * s) / 2 - cam.y * s };
}
function cellAt(e) {
  const x = Math.floor((e.clientX - view.ox) / view.s), y = Math.floor((e.clientY - view.oy) / view.s);
  return sim ? sim.idx(x, y) : -1;
}

// ---------- 介面 ----------
// 開局先暫停：可以先看地圖、先畫路，按「開始」或空白鍵才開始跑
function startPaused() {
  paused = true; $('btnPause').dataset.first = '開始';
  toast('遊戲暫停中：先把路畫好，按右下的「開始」或空白鍵開始', 4000);
}
function toast(msg, ms = 1400) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
function shake(id) { const el = $(id); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
const FAIL = {
  road: ['道路用完了，等下一週補給', 'nRoad'], bridge: ['過河需要橋', 'nBridge'], area: ['超出目前的範圍', null],
  ring: ['沒有圓環了', 'nRing'], notroad: ['要放在道路上（一個路口只能放一樣）', null], hw: ['沒有高架道了', 'nHw'],
  end: ['兩端不能在水上或山上', null], short: ['高架道至少要隔 3 格', null],
  light: ['沒有紅綠燈了', 'nLight'], notinter: ['紅綠燈要放在三條路以上交會的路口', null],
  mount: ['山上不能鋪路，用隧道穿過去', 'nTun'], tun: ['沒有隧道了', 'nTun'],
  tunline: ['隧道要直線（橫、直或斜 45 度），而且中間全部是山', null], tunlong: ['隧道最長 9 格', null],
  lot: ['沒有露天停車場了', 'nLot'], lotpos: ['停車場要放在公司或夜市（或它們的停車場）旁邊的空地', null],
  garage: ['沒有室內停車場了', 'nGarage'], notoffice: ['室內停車場要點在公司或夜市上', null],
};
function fail(why) {
  const f = FAIL[why];
  if (!f) return;
  toast(f[0]); if (f[1]) shake(f[1]); snd.play('fail', 0.3);
}

function updHud() {
  $('score').textContent = sim.score;
  $('best').textContent = Math.max(best, sim.score);
  const td = sim.td;
  $('weekLbl').textContent = `第 ${sim.day} 天　${clockOf(td)}　${phaseOfDay(td)}`;
  $('dayBar').style.width = `${(td / DAY_LEN) * 100}%`;
  $('dayBar').style.background = td < MORNING_END ? 'linear-gradient(90deg,#ffb36b,#ff7a59)' : td < EVENING ? '#3fd0ff' : td < NIGHT ? 'linear-gradient(90deg,#ff7a59,#c08cff)' : '#3a4580';
  $('nRoad').textContent = sim.inv.road; $('nRing').textContent = sim.inv.ring;
  $('nHw').textContent = sim.inv.hw; $('nBridge').textContent = sim.inv.bridge;
  $('nLight').textContent = sim.inv.light; $('nTun').textContent = sim.inv.tun;
  $('nLot').textContent = sim.inv.lot; $('nGarage').textContent = sim.inv.garage;
  $('btnTun').hidden = !sim.hasMount(); $('chipBridge').hidden = !sim.hasWater();
  for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === tool);
  $('btnPause').textContent = paused ? '開始' === $('btnPause').dataset.first ? '開始' : '繼續' : '暫停';
  $('btnPause').classList.toggle('hot', paused && $('modal').hidden && !sim.over);
  $('btnSpeed').textContent = `${speed}×`;
  $('btnSound').textContent = snd.label();
}

function modal(html) { const m = $('modal'); m.innerHTML = html; m.hidden = false; return m; }
function closeModal() { $('modal').hidden = true; }

function showStart() {
  const m = modal(`<div class="card">
    <h1>夜城通勤</h1>
    <p>城市入夜，大家都要上班。幫他們把路鋪好。</p>
    <label class="mapsel">地圖 <select id="mapSel">
      <option value="random">隨機地圖</option>
      ${maps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}
    </select></label>
    <p class="mapdesc" id="mapDesc"></p>
    <ul>
      <li><b>拖曳</b>畫路，把房子接到<b>同色</b>的大樓。</li>
      <li>每天早上 6 點大家同時出門上班，<b>9 點前</b>到公司算準時，得 1 分。傍晚 5 點一起下班回家。</li>
      <li>公司的菱形是職缺：實心＝到班、外框＝在路上、暗的＝沒人來。</li>
      <li>同一戶的兩個人可能在不同顏色的公司上班（房子會一半一半兩種顏色），兩邊的公司都要接得到。</li>
      <li>9 點還有人沒到，紅圈就變長；全員到齊會慢慢消。紅圈繞滿一圈就結束。</li>
      <li>第 ${MARKET_FIRST} 天起會開<b style="color:#ff9a3c">夜市</b>（橘色，誰都能去）：附近住戶（右上角有橘點）下班後從公司直接開去逛，逛完才回家。晚上 10 點收攤前沒到的客人會讓夜市的紅圈變長。夜市要接到客人上班公司的路，也可以放停車場。</li>
      <li>公司本身只有 3 個車位（看公司下方的 P）。車位滿了，後來的車會堵在門口。用「停車場」放在公司旁邊的空地加車位，或用「室內停車」點公司。</li>
      <li>門口一次只能進一台車，停車場也能接路當門口，多幾個門口可以分散排隊。</li>
      <li>路口一次只能過一台車，還要減速轉彎，車多就會塞。</li>
      <li>過河自動用橋；山上不能鋪路，要用<b>隧道</b>工具點山的兩邊。</li>
      <li>每週補給道路，並從兩樣道具中挑一個。</li>
      <li><b>右鍵拖曳</b>或「拆除」可以拆路，道路會退回。空白鍵暫停（暫停時也能畫路）。開局和每天早上 6 點都會自動暫停，畫好路再按「繼續」。</li>
    </ul>
    <button class="primary" id="go">開始</button></div>`);
  const sel = m.querySelector('#mapSel');
  sel.value = maps.some((x) => x.id === mapId) ? mapId : 'random';
  const pick = () => {
    mapId = sel.value; localStorage.setItem('nc-map', mapId);
    m.querySelector('#mapDesc').textContent = mapId === 'random' ? '每次都不一樣的河、湖和山。' : maps.find((x) => x.id === mapId).desc;
    newGame();
  };
  sel.onchange = pick; pick();
  m.querySelector('#go').onclick = () => { snd.unlock(); closeModal(); startPaused(); };
}
function showChoice() {
  const m = modal(`<div class="card"><h2>第 ${sim.day} 天：補給</h2>
    <p>拿到補給：道路 +${OPTIONS.road}、露天停車場 +${SUPPLY_LOT}。再選一樣：</p>
    <div class="choices">${sim.choice.map((o, i) => `<button data-k="${i}"><b>${ITEM[o.k].name} +${o.n}</b><small>${ITEM[o.k].desc}</small></button>`).join('')}</div></div>`);
  for (const b of m.querySelectorAll('[data-k]')) b.onclick = () => { sim.choose(Number(b.dataset.k)); closeModal(); };
}
function showOver() {
  const isBest = sim.score > best;
  if (isBest) { best = sim.score; localStorage.setItem(`nc-best-${sim.map ? mapId : 'random'}`, String(best)); }
  const m = modal(`<div class="card"><h2>城市癱瘓了</h2>
    <p>${sim.buildings[sim.overBy]?.type === 'market' ? '有個夜市客人一直來不了。' : '有間公司缺人太久。'}撐到第 ${sim.day} 天，得分：</p>
    <div class="big">${sim.score}</div>
    <p style="text-align:center">${isBest ? '新紀錄！' : `最佳紀錄 ${best}`}</p>
    <button class="primary" id="again">再玩一次</button>
    <button class="secondary" id="other">換地圖</button></div>`);
  m.querySelector('#again').onclick = () => { newGame(); closeModal(); startPaused(); };
  m.querySelector('#other').onclick = () => { paused = true; showStart(); };
}

function newGame() {
  const m = maps.find((x) => x.id === mapId);
  sim = new Sim(m ? { map: m } : {}); parkHint = false;
  best = Number(localStorage.getItem(`nc-best-${m ? m.id : 'random'}`) || 0);
  cam.ready = false; fx = []; hwStart = -1; drag = null;
  window.__game = { get sim() { return sim; }, get view() { return view; }, setSpeed: (v) => { speed = v; }, setPaused: (v) => { paused = v; } };
}

// ---------- 事件 ----------
let parkHint = false; // 第一次有車因為車位滿了卡在門口：提示放停車場
function handleEvents() {
  if (!parkHint && sim.buildings.some((o) => o.fullT != null && sim.t - o.fullT < 0.2)) {
    parkHint = true;
    toast('公司車位滿了，車子卡在門口！選下面的「停車場」放在公司旁邊的空地，一個多停 2 台', 5000);
    shake('nLot');
  }
  for (const ev of sim.events) {
    if (ev.type === 'deliver') {
      const b = sim.buildings[sim.bld[ev.cell]];
      fx.push({ type: 'text', text: '+1', x: b.x + 1, y: b.y - 0.15, color: COLORS[ev.color], age: 0, life: 1 });
      snd.play('deliver', 0.09);
    } else if (ev.type === 'spawn') {
      const b = sim.buildings[ev.b], c = b.type === 'office' || b.type === 'market' ? 1 : 0.5;
      fx.push({ type: 'ring', x: b.x + c, y: b.y + c, color: colorOf(b.color), age: 0, life: 1.2 });
      if (b.type === 'market' && sim.t > 0) toast(`夜市開張了！半徑 ${MARKET_R} 格內的住戶下班會先來逛`, 4000);
      if (sim.t > 0) snd.play('spawn', 0.3);
    } else if (ev.type === 'late') {
      const b = sim.buildings[sim.bld[ev.cell]];
      fx.push({ type: 'text', text: '遲到', x: b.x + 1, y: b.y - 0.15, color: '#8f9bc4', age: 0, life: 1.2 });
    } else if (ev.type === 'miss') {
      const b = sim.buildings[ev.b];
      fx.push({ type: 'text', text: sim.buildings[ev.b].type === 'market' ? `少 ${ev.n} 位客人` : `缺 ${ev.n} 人`, x: b.x + 1, y: b.y - 0.2, color: '#ff5a5a', age: 0, life: 2.5 });
      snd.play('warn', 0.5);
    } else if (ev.type === 'week') { snd.play('week', 0); showChoice(); }
    else if (ev.type === 'over') { snd.play('over', 0); showOver(); }
  }
  sim.events.length = 0;
}

function eraseAt(c) { if (c >= 0 && sim.eraseCell(c)) snd.play('erase'); }
function lineCells(a, b) {
  const [ax, ay] = sim.xy(a), [bx, by] = sim.xy(b), n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  const out = [];
  for (let k = 1; k <= n; k++) out.push(sim.idx(Math.round(ax + (bx - ax) * k / n), Math.round(ay + (by - ay) * k / n)));
  return out;
}
const blocked = () => !sim || !$('modal').hidden;

cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  if (blocked()) return;
  snd.unlock();
  const c = cellAt(e);
  hover = c;
  const mode = e.button === 2 || tool === 'erase' ? 'erase' : tool;
  if (mode === 'erase') { drag = { mode, last: c }; eraseAt(c); }
  else if (mode === 'road') drag = { mode, last: c };
  else if (mode === 'ring') { const r = sim.placeRing(c); r.ok ? snd.play('road', 0) : fail(r.why); }
  else if (mode === 'light') { const r = sim.placeLight(c); r.ok ? snd.play('road', 0) : fail(r.why); }
  else if (mode === 'lot') { const r = sim.placeLot(c); r.ok ? snd.play('spawn', 0) : fail(r.why); }
  else if (mode === 'garage') { const r = sim.placeGarage(c); r.ok ? snd.play('week', 0) : fail(r.why); }
  else if (mode === 'hw' || mode === 'tun') {
    if (hwStart < 0) {
      if (sim.inv[mode] <= 0) fail(mode);
      else if (c >= 0 && sim._endOk(c)) hwStart = c;
      else fail('end');
    } else {
      const r = mode === 'hw' ? sim.addHighway(hwStart, c) : sim.addTunnel(hwStart, c);
      if (r.ok) snd.play('week', 0); else if (r.why !== 'dup') fail(r.why);
      hwStart = -1;
    }
  }
  if (drag) cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!sim) return;
  const c = cellAt(e);
  hover = c;
  if (!drag || c === drag.last || c < 0) return;
  if (drag.last < 0) { drag.last = c; return; }
  for (const n of lineCells(drag.last, c)) {
    if (drag.mode === 'road') {
      const r = sim.addEdge(drag.last, n);
      if (r.ok) snd.play('road', 0.03); else fail(r.why);
    } else eraseAt(n);
    drag.last = n;
  }
});
const endDrag = () => { drag = null; };
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('pointerleave', () => { if (!drag) hover = -1; });

function setTool(t) { tool = t; hwStart = -1; }
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => setTool(b.dataset.tool);
$('btnPause').onclick = () => { if (!blocked()) { paused = !paused; delete $('btnPause').dataset.first; } };
$('btnSpeed').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 3 : 1; };
$('btnSound').onclick = () => snd.cycle();
addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); if (!blocked()) { paused = !paused; delete $('btnPause').dataset.first; } }
  const t = { Digit1: 'road', Digit2: 'erase', Digit3: 'ring', Digit4: 'light', Digit5: 'hw', Digit6: 'tun', Digit7: 'lot', Digit8: 'garage' }[e.code];
  if (t) setTool(t);
  if (e.code === 'Escape') hwStart = -1;
});

// ---------- 主迴圈 ----------
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!paused && !sim.over && !sim.choice && $('modal').hidden) {
    acc += dt * speed;
    let n = 0;
    const day0 = sim.day;
    while (acc >= 1 / 60 && n < 12) {
      sim.step(1 / 60); acc -= 1 / 60; n++;
      if (sim.day !== day0 && !sim.over) { // 每天早上 6 點自動暫停，讓玩家先規劃
        paused = true; acc = 0;
        toast(`第 ${sim.day} 天早上 6:00，已暫停：畫好路再按「繼續」或空白鍵`, 3500);
        break;
      }
    }
    if (n >= 12) acc = 0;
  }
  handleEvents();
  for (const f of fx) f.age += dt;
  fx = fx.filter((f) => f.age < f.life);
  updateCam(dt);
  draw(ctx, sim, { ...view, cw: innerWidth, ch: innerHeight, time: now / 1000, fx, hover, tool: drag?.mode || tool, hwStart });
  updHud();
  requestAnimationFrame(frame);
}

// 讀內建地圖清單；讀不到就只有隨機地圖
try {
  const ids = await (await fetch('maps/index.json')).json();
  maps = await Promise.all(ids.map(async (id) => ({ id, ...(await (await fetch(`maps/${id}.json`)).json()) })));
} catch { maps = []; }
newGame();
showStart();
requestAnimationFrame(frame);
