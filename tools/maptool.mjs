// 地圖工具：node tools/maptool.mjs <指令>
//   list            列出內建地圖
//   show <id>       印出地圖與地形比例
//   check <id>      檢查格式＋機器人試玩，判斷難度
//   add <id>        檢查通過才加進 maps/index.json（遊戲選單）
//   remove <id>     從選單拿掉（不刪檔）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Sim } from '../js/sim.js';
import { botGame } from './bot.mjs';

const dir = new URL('../maps/', import.meta.url);
const indexFile = new URL('index.json', dir);
const readIndex = () => JSON.parse(readFileSync(indexFile, 'utf8'));
const writeIndex = (l) => writeFileSync(indexFile, JSON.stringify(l) + '\n');
const load = (id) => {
  const f = new URL(`${id}.json`, dir);
  if (!existsSync(f)) { console.log(`找不到 maps/${id}.json`); process.exit(1); }
  return JSON.parse(readFileSync(f, 'utf8'));
};

function stats(m) {
  const H = m.rows.length, W = m.rows[0]?.length || 0;
  let water = 0, mount = 0;
  for (const r of m.rows) for (const ch of r) { if (ch === '~') water++; if (ch === '^') mount++; }
  return { W, H, water: water / (W * H), mount: mount / (W * H) };
}

function validate(m) {
  const err = [], warn = [];
  if (!m.name) err.push('缺 name（地圖名稱）');
  if (!m.desc) warn.push('缺 desc（一句說明，會顯示在選單）');
  if (!Array.isArray(m.rows) || !m.rows.length) { err.push('缺 rows'); return { err, warn }; }
  const { W, H, water, mount } = stats(m);
  m.rows.forEach((r, y) => {
    if (r.length !== W) err.push(`第 ${y} 行長度 ${r.length}，應為 ${W}`);
    if (!/^[.~^]*$/.test(r)) err.push(`第 ${y} 行有不認得的字元（只能用 . ~ ^）`);
  });
  if (W < 24 || W > 56 || H < 16 || H > 36) err.push(`大小 ${W}×${H} 超出範圍（寬 24–56、高 16–36）`);
  if (W * H >= 4096) err.push('格子總數要小於 4096');
  if (water + mount > 0.6) err.push(`水＋山佔 ${Math.round((water + mount) * 100)}%，太多（上限 60%）`);
  else if (water + mount > 0.45) warn.push(`水＋山佔 ${Math.round((water + mount) * 100)}%，偏多（自創地圖建議 45% 以下；真實城市可以接受，看開局範圍和難度）`);
  const [cx, cy] = m.center || [W / 2, H / 2];
  if (cx < 0 || cy < 0 || cx >= W || cy >= H) err.push(`center (${cx},${cy}) 在地圖外`);
  if (err.length) return { err, warn };
  // 開局範圍（14×9）要夠多平地
  const s = new Sim({ map: m, seed: 1 }), A = s.area;
  let land = 0;
  for (let y = A.y0; y < A.y0 + A.h; y++) for (let x = A.x0; x < A.x0 + A.w; x++) if (m.rows[y][x] === '.') land++;
  if (land / (A.w * A.h) < 0.7) err.push(`開局範圍平地只有 ${Math.round(land / (A.w * A.h) * 100)}%（至少 70%）`);
  // 平地連通：從中心不過水不過山能走到多少平地
  const seen = new Set(), q = [];
  let start = -1;
  for (let r = 0; r < 6 && start < 0; r++) for (let y = Math.round(cy) - r; y <= Math.round(cy) + r && start < 0; y++) for (let x = Math.round(cx) - r; x <= Math.round(cx) + r; x++) if (m.rows[y]?.[x] === '.') { start = y * W + x; break; }
  if (start >= 0) { seen.add(start); q.push(start); }
  while (q.length) {
    const u = q.pop(), x = u % W, y = (u / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, v = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen.has(v) || m.rows[ny][nx] !== '.') continue;
      seen.add(v); q.push(v);
    }
  }
  let totalLand = 0; for (const r of m.rows) for (const ch of r) if (ch === '.') totalLand++;
  const reach = seen.size / totalLand;
  if (reach < 0.5) warn.push(`從中心不靠橋和隧道只走得到 ${Math.round(reach * 100)}% 的平地，玩家會很依賴橋／隧道`);
  return { err, warn, reach };
}

function show(m) {
  const { W, H, water, mount } = stats(m);
  console.log(`${m.name}（${W}×${H}）水 ${Math.round(water * 100)}%  山 ${Math.round(mount * 100)}%  中心 ${JSON.stringify(m.center || [W / 2, H / 2])}`);
  console.log(m.desc || '');
  console.log(m.rows.join('\n'));
}

function check(id) {
  const m = load(id);
  show(m);
  const { err, warn, reach } = validate(m);
  for (const e of err) console.log('✗', e);
  for (const w of warn) console.log('⚠', w);
  if (err.length) return false;
  const seeds = [1, 2, 3, 4, 5, 6];
  const res = seeds.map((seed) => botGame(new Sim({ map: m, seed }), 60 * 30));
  const days = res.map((r) => r.day).sort((a, b) => a - b);
  const med = (days[2] + days[3]) / 2;
  console.log(`機器人試玩 ${seeds.length} 局：撐到第 ${res.map((r) => r.day).join('、')} 天（中位數 ${med}），平地連通 ${Math.round(reach * 100)}%`);
  if (med < 10) console.log('⚠ 太難：機器人中位數不到第 10 天（隨機地圖約第 18–22 天）');
  else if (med > 40) console.log('⚠ 太簡單：機器人中位數超過第 40 天');
  else console.log('✓ 難度正常');
  return med >= 8;
}

const [cmd, id] = process.argv.slice(2);
if (cmd === 'list') {
  for (const x of readIndex()) { const m = load(x); const st = stats(m); console.log(`${x}\t${m.name}\t${st.W}×${st.H}\t${m.desc || ''}`); }
} else if (cmd === 'show' && id) show(load(id));
else if (cmd === 'check' && id) process.exit(check(id) ? 0 : 1);
else if (cmd === 'add' && id) {
  if (!check(id)) { console.log('檢查沒過，沒有加入選單'); process.exit(1); }
  const l = readIndex();
  if (!l.includes(id)) { l.push(id); writeIndex(l); }
  console.log(`已加入選單：${l.join(', ')}`);
} else if (cmd === 'remove' && id) {
  writeIndex(readIndex().filter((x) => x !== id));
  console.log('已從選單拿掉（檔案還在）');
} else {
  console.log('用法：node tools/maptool.mjs list | show <id> | check <id> | add <id> | remove <id>');
}
