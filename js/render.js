// 畫面：夜晚霓虹風格，全部用 canvas 畫
import { COLORS, JOB_MAX, LOT_CAP, GARAGE_CAP, EVENING, NIGHT, colorOf } from './sim.js';

const BG = '#070b16', AREA = '#0e1528', DOT = '#1c2744', WATER = '#0b2a42', RIPPLE = '#1f5a80';
const MOUNT = '#1d1a30', PEAK = '#3a3358', SNOW = '#8f87b8';
const ROAD_EDGE = '#34446e', ROAD = '#19213a', DASH = '#46588a', HW = '#a08cff';

const cxy = (sim, i) => [(i % sim.W) + 0.5, ((i / sim.W) | 0) + 0.5];

export function hwCtrl(sim, e) {
  const p = Math.min(e.a, e.b), q = Math.max(e.a, e.b);
  const [px, py] = cxy(sim, p), [qx, qy] = cxy(sim, q);
  return [(px + qx) / 2 - (qy - py) * 0.18, (py + qy) / 2 + (qx - px) * 0.18];
}

// 車的位置與方向（世界座標，單位＝格）
export function carPose(sim, c) {
  if (!c.onRoad) return null;
  const a = c.path[c.i], b = c.path[c.i + 1], e = sim.nb[a].get(b);
  if (!e) return null;
  const [ax, ay] = cxy(sim, a), [bx, by] = cxy(sim, b);
  const u = Math.min(1, c.t / e.len);
  let x, y, ang;
  if (!e.hw) { x = ax + (bx - ax) * u; y = ay + (by - ay) * u; ang = Math.atan2(by - ay, bx - ax); }
  else {
    const [kx, ky] = hwCtrl(sim, e), m = 1 - u;
    x = m * m * ax + 2 * m * u * kx + u * u * bx; y = m * m * ay + 2 * m * u * ky + u * u * by;
    ang = Math.atan2(2 * m * (ky - ay) + 2 * u * (by - ky), 2 * m * (kx - ax) + 2 * u * (bx - kx));
  }
  const L = e.hw ? 0.08 : 0.14; // 靠右行駛
  return [x - Math.sin(ang) * L, y + Math.cos(ang) * L, ang];
}

function rrect(ctx, x, y, w, h, r, keep = false) {
  if (!keep) ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function draw(ctx, sim, v) {
  const { s, ox, oy, cw, ch, time } = v;
  const X = (x) => ox + x * s, Y = (y) => oy + y * s;
  const { W, H } = sim, A = sim.area, th = sim.map?.theme || {};
  ctx.fillStyle = th.bg || BG; ctx.fillRect(0, 0, cw, ch);

  // 地面＋格點
  ctx.fillStyle = th.area || AREA; rrect(ctx, X(A.x0), Y(A.y0), A.w * s, A.h * s, s * 0.35); ctx.fill();
  ctx.fillStyle = DOT;
  const dr = Math.max(1, s * 0.05);
  for (let y = A.y0; y < A.y0 + A.h; y++) for (let x = A.x0; x < A.x0 + A.w; x++) ctx.fillRect(X(x + 0.5) - dr / 2, Y(y + 0.5) - dr / 2, dr, dr);

  // 水
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!sim.water[y * W + x]) continue;
    ctx.fillStyle = th.water || WATER; ctx.fillRect(X(x) - 0.5, Y(y) - 0.5, s + 1, s + 1);
    ctx.strokeStyle = RIPPLE; ctx.lineWidth = Math.max(1, s * 0.04);
    const ph = Math.sin(time * 1.3 + x * 0.9 + y * 0.6);
    ctx.globalAlpha = 0.35 + 0.25 * ph;
    ctx.beginPath(); ctx.moveTo(X(x + 0.2 + 0.1 * ph), Y(y + 0.4)); ctx.lineTo(X(x + 0.55 + 0.1 * ph), Y(y + 0.4)); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // 山
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!sim.mount[y * W + x]) continue;
    ctx.fillStyle = th.mount || MOUNT; ctx.fillRect(X(x) - 0.5, Y(y) - 0.5, s + 1, s + 1);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!sim.mount[y * W + x]) continue;
    const h = 0.32 + ((x * 7 + y * 13) % 5) * 0.05, cx = x + 0.5 + (((x * 3 + y) % 3) - 1) * 0.08;
    ctx.fillStyle = PEAK; ctx.beginPath();
    ctx.moveTo(X(cx), Y(y + 0.72 - h)); ctx.lineTo(X(cx + 0.3), Y(y + 0.72)); ctx.lineTo(X(cx - 0.3), Y(y + 0.72)); ctx.fill();
    ctx.fillStyle = SNOW; ctx.beginPath();
    ctx.moveTo(X(cx), Y(y + 0.72 - h)); ctx.lineTo(X(cx + 0.09), Y(y + 0.81 - h)); ctx.lineTo(X(cx - 0.09), Y(y + 0.81 - h)); ctx.fill();
  }
  // 範圍外變暗
  ctx.fillStyle = 'rgba(4,7,14,0.72)';
  ctx.beginPath(); ctx.rect(0, 0, cw, ch);
  rrect(ctx, X(A.x0), Y(A.y0), A.w * s, A.h * s, s * 0.35, true);
  ctx.fill('evenodd');
  ctx.strokeStyle = '#26345e'; ctx.lineWidth = Math.max(1, s * 0.04);
  rrect(ctx, X(A.x0), Y(A.y0), A.w * s, A.h * s, s * 0.35); ctx.stroke();

  // 道路
  ctx.lineCap = 'round';
  const seg = (e) => { const [ax, ay] = cxy(sim, e.a), [bx, by] = cxy(sim, e.b); ctx.moveTo(X(ax), Y(ay)); ctx.lineTo(X(bx), Y(by)); };
  const roads = [...sim.edges.values()].filter((e) => !e.hw && !e.tun);
  // 隧道：虛線＋兩端洞口
  for (const e of sim.edges.values()) {
    if (!e.tun) continue;
    const [ax, ay] = cxy(sim, e.a), [bx, by] = cxy(sim, e.b);
    ctx.strokeStyle = 'rgba(180,170,230,0.45)'; ctx.lineWidth = s * 0.16; ctx.setLineDash([s * 0.18, s * 0.22]);
    ctx.beginPath(); ctx.moveTo(X(ax), Y(ay)); ctx.lineTo(X(bx), Y(by)); ctx.stroke(); ctx.setLineDash([]);
    const ang = Math.atan2(by - ay, bx - ax);
    for (const [x, y, d] of [[ax, ay, 1], [bx, by, -1]]) {
      ctx.save(); ctx.translate(X(x + Math.cos(ang) * 0.45 * d), Y(y + Math.sin(ang) * 0.45 * d)); ctx.rotate(ang + (d < 0 ? Math.PI : 0));
      ctx.fillStyle = '#05070d'; ctx.strokeStyle = '#8f87b8'; ctx.lineWidth = s * 0.06;
      ctx.beginPath(); ctx.arc(0, 0, s * 0.3, -Math.PI / 2, Math.PI / 2); ctx.fill(); ctx.stroke(); ctx.restore();
    }
  }
  ctx.strokeStyle = '#7d8fb8'; ctx.lineWidth = s * 0.74; ctx.beginPath();
  for (const e of roads) if (sim.water[e.a] || sim.water[e.b]) seg(e);
  ctx.stroke(); // 橋的欄杆
  ctx.strokeStyle = ROAD_EDGE; ctx.lineWidth = s * 0.6; ctx.beginPath(); for (const e of roads) seg(e); ctx.stroke();
  ctx.strokeStyle = ROAD; ctx.lineWidth = s * 0.48; ctx.beginPath(); for (const e of roads) seg(e); ctx.stroke();
  ctx.strokeStyle = DASH; ctx.lineWidth = Math.max(1, s * 0.035); ctx.setLineDash([s * 0.14, s * 0.16]);
  ctx.beginPath(); for (const e of roads) seg(e); ctx.stroke(); ctx.setLineDash([]);
  for (const i of sim.rings) {
    const [x, y] = cxy(sim, i);
    ctx.fillStyle = ROAD; ctx.beginPath(); ctx.arc(X(x), Y(y), s * 0.46, 0, 7); ctx.fill();
    ctx.strokeStyle = '#9fb3e6'; ctx.lineWidth = s * 0.06; ctx.stroke();
    ctx.fillStyle = '#2b6b4a'; ctx.beginPath(); ctx.arc(X(x), Y(y), s * 0.17, 0, 7); ctx.fill();
  }

  // 紅綠燈：橫桿＝橫向、直桿＝直向，綠燈那組亮綠
  for (const [i, L] of sim.lights) {
    const [x, y] = cxy(sim, i), r = s * 0.22;
    ctx.fillStyle = '#05070d'; rrect(ctx, X(x) - r, Y(y) - r, r * 2, r * 2, r * 0.4); ctx.fill();
    const g = (ph) => (L.pending ? '#ffb02e' : L.ph === ph ? '#39ff7a' : '#ff3d4d');
    ctx.fillStyle = g(0); ctx.fillRect(X(x) - r * 0.8, Y(y) - r * 0.18, r * 1.6, r * 0.36);
    ctx.fillStyle = g(1); ctx.fillRect(X(x) - r * 0.18, Y(y) - r * 0.8, r * 0.36, r * 1.6);
  }

  // 車（在建築下面，看起來像從房子開出來）
  for (const c of sim.cars) {
    if (c.onRoad) { // 隧道裡看不到車
      const e = sim.nb[c.path[c.i]].get(c.path[c.i + 1]);
      if (e && e.tun && c.t > 0.4 && c.t < e.len - 0.4) continue;
    }
    const p = carPose(sim, c);
    if (p) drawCar(ctx, X(p[0]), Y(p[1]), p[2], s, COLORS[c.color]);
  }

  // 高架道（蓋在一般道路和車上面）
  for (const e of sim.edges.values()) {
    if (!e.hw) continue;
    const [ax, ay] = cxy(sim, e.a), [bx, by] = cxy(sim, e.b), [kx, ky] = hwCtrl(sim, e);
    const path = () => { ctx.beginPath(); ctx.moveTo(X(ax), Y(ay)); ctx.quadraticCurveTo(X(kx), Y(ky), X(bx), Y(by)); };
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = s * 0.5; path(); ctx.stroke();
    ctx.strokeStyle = HW; ctx.globalAlpha = 0.9; ctx.lineWidth = s * 0.32; path(); ctx.stroke(); ctx.globalAlpha = 1;
    for (const [x, y] of [[ax, ay], [bx, by]]) { ctx.fillStyle = HW; ctx.beginPath(); ctx.arc(X(x), Y(y), s * 0.2, 0, 7); ctx.fill(); }
  }
  for (const c of sim.cars) {
    if (c.state !== 'go' && c.state !== 'back') continue;
    const e = c.onRoad && sim.nb[c.path[c.i]].get(c.path[c.i + 1]);
    if (!e || !e.hw) continue;
    const p = carPose(sim, c);
    drawCar(ctx, X(p[0]), Y(p[1]), p[2], s, COLORS[c.color]);
  }

  // 建築
  for (const b of sim.buildings) {
    const col = colorOf(b.color);
    if (b.removed) continue;
    if (b.type === 'lot') { // 露天停車場：柏油＋停車格線＋停著的車
      const o = sim.buildings[b.owner], k = o.lots.indexOf(b.id);
      const parked = Math.max(0, Math.min(LOT_CAP, o.present - sim.baseCap(o) - o.garage * GARAGE_CAP - k * LOT_CAP));
      const x = X(b.x), y = Y(b.y);
      ctx.fillStyle = '#1a2036'; rrect(ctx, x + s * 0.06, y + s * 0.06, s * 0.88, s * 0.88, s * 0.12); ctx.fill();
      ctx.strokeStyle = col; ctx.globalAlpha = 0.6; ctx.lineWidth = Math.max(1, s * 0.04); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(230,236,255,0.45)'; ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.beginPath(); ctx.moveTo(x + s * 0.5, y + s * 0.18); ctx.lineTo(x + s * 0.5, y + s * 0.82); ctx.stroke();
      for (let k2 = 0; k2 < parked; k2++) drawCar(ctx, x + s * (0.3 + k2 * 0.4), y + s * 0.5, Math.PI / 2, s * 0.85, col);
      continue;
    }
    if (b.type === 'market') { // 夜市：攤位＋一串燈籠，晚上亮起來
      const x = X(b.x), y = Y(b.y), td = sim.td, open = td >= EVENING && td < NIGHT;
      const flash = b.overflow > 0.5 && Math.sin(time * 8) > 0;
      ctx.fillStyle = col; ctx.globalAlpha = open ? 0.24 : 0.1; rrect(ctx, x, y, s * 2, s * 2, s * 0.4); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#1c1420'; rrect(ctx, x + s * 0.12, y + s * 0.12, s * 1.76, s * 1.76, s * 0.3); ctx.fill();
      ctx.strokeStyle = flash ? '#ff4b4b' : col; ctx.lineWidth = s * 0.09; ctx.stroke();
      // 攤位遮雨棚（紅白條）
      for (let k = 0; k < 3; k++) {
        const sx = x + s * (0.3 + k * 0.5);
        ctx.fillStyle = k % 2 ? '#f4efe6' : '#e0483e'; ctx.fillRect(sx, y + s * 0.95, s * 0.42, s * 0.22);
        ctx.fillStyle = '#3a2a33'; ctx.fillRect(sx + s * 0.04, y + s * 1.17, s * 0.34, s * 0.2);
      }
      // 燈籠：營業時一閃一閃
      ctx.strokeStyle = 'rgba(255,220,170,0.5)'; ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.beginPath(); ctx.moveTo(x + s * 0.3, y + s * 0.5); ctx.quadraticCurveTo(x + s, y + s * 0.8, x + s * 1.7, y + s * 0.5); ctx.stroke();
      for (let k = 0; k < 5; k++) {
        const u = k / 4, lx = x + s * (0.3 + 1.4 * u), ly = y + s * (0.5 + 0.3 * 2 * u * (1 - u));
        ctx.fillStyle = open ? (Math.sin(time * 3 + k) > -0.3 ? '#ffb347' : '#ff7a2f') : '#5a4030';
        ctx.beginPath(); ctx.arc(lx, ly + s * 0.08, s * 0.09, 0, 7); ctx.fill();
      }
      ctx.font = `bold ${Math.max(9, Math.round(s * 0.3))}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a8'; ctx.fillText(`夜市 ${b.visits}/${b.want || sim.marketHouses(b).length}`, x + s, y + s * 0.36);
      const cap = sim.cap(b), full = b.present >= cap && sim.t - (b.fullT ?? -9) < 1;
      ctx.fillStyle = full ? '#ff5a5a' : 'rgba(255,225,200,0.85)';
      ctx.fillText(`P ${b.present}/${cap}${b.garage ? ' ▣' : ''}`, x + s, y + s * 1.78);
      if (b.overflow > 0) {
        ctx.strokeStyle = '#ff4646'; ctx.lineWidth = s * 0.14; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x + s, y + s, s * 1.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, b.overflow)); ctx.stroke();
      }
      continue;
    }
    if (b.type === 'house') {
      const x = X(b.x), y = Y(b.y);
      ctx.fillStyle = col; ctx.globalAlpha = 0.18; rrect(ctx, x + s * 0.02, y + s * 0.02, s * 0.96, s * 0.96, s * 0.24); ctx.fill();
      ctx.globalAlpha = 1; rrect(ctx, x + s * 0.14, y + s * 0.14, s * 0.72, s * 0.72, s * 0.16); ctx.fill();
      const c2 = sim.cars[b.cars[1]].color;
      if (c2 !== b.color) { // 兩個人在不同色公司上班：右下半邊塗第二個人的顏色
        ctx.save(); rrect(ctx, x + s * 0.14, y + s * 0.14, s * 0.72, s * 0.72, s * 0.16); ctx.clip();
        ctx.fillStyle = COLORS[c2]; ctx.beginPath(); ctx.moveTo(x + s * 0.86, y + s * 0.14); ctx.lineTo(x + s * 0.86, y + s * 0.86); ctx.lineTo(x + s * 0.14, y + s * 0.86); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#0b1020'; ctx.fillRect(x + s * 0.4, y + s * 0.38, s * 0.2, s * 0.2);
      const home = b.cars.filter((id) => sim.cars[id].state === 'home').length;
      ctx.fillStyle = '#fff7d6';
      for (let k = 0; k < home; k++) ctx.fillRect(x + s * (0.3 + k * 0.28), y + s * 0.7, s * 0.14, s * 0.08);
      if (b.forMarket >= 0) { // 夜市商圈內的住戶：右上角小橘點
        ctx.fillStyle = '#05070d'; ctx.beginPath(); ctx.arc(x + s * 0.84, y + s * 0.16, s * 0.13, 0, 7); ctx.fill();
        ctx.fillStyle = colorOf(-1); ctx.beginPath(); ctx.arc(x + s * 0.84, y + s * 0.16, s * 0.09, 0, 7); ctx.fill();
      }
    } else {
      const x = X(b.x), y = Y(b.y), warn = b.overflow > 0.5;
      const flash = warn && Math.sin(time * 8) > 0;
      ctx.fillStyle = col; ctx.globalAlpha = 0.16; rrect(ctx, x, y, s * 2, s * 2, s * 0.4); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#10182e'; rrect(ctx, x + s * 0.12, y + s * 0.12, s * 1.76, s * 1.76, s * 0.3); ctx.fill();
      ctx.strokeStyle = flash ? '#ff4b4b' : col; ctx.lineWidth = s * 0.09; ctx.stroke();
      // 需求點：4×3 菱形
      // 職缺：實心＝已到班、外框＝路上、暗＝沒人來
      for (let k = 0; k < Math.min(JOB_MAX, b.jobs); k++) {
        const px = x + s * (0.5 + (k % 4) * 0.33), py = y + s * (0.62 + ((k / 4) | 0) * 0.38), r = s * 0.11;
        ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath();
        if (k < b.present) { ctx.fillStyle = col; ctx.fill(); }
        else if (k < b.assigned) { ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, s * 0.04); ctx.stroke(); }
        else { ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill(); }
      }
      // 車位：P 已停／總車位（滿了變紅）
      const cap = sim.cap(b), full = b.present >= cap && sim.t - (b.fullT ?? -9) < 1, short = b.jobs - cap;
      ctx.font = `bold ${Math.max(9, Math.round(s * 0.3))}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillStyle = full || short > 0 ? '#ff5a5a' : 'rgba(200,210,245,0.85)';
      ctx.fillText(`P ${b.present}/${cap}${b.garage ? ' ▣' : ''}${short > 0 ? ` 少${short}格` : ''}`, x + s, y + s * 1.82);
      if (b.overflow > 0) {
        ctx.strokeStyle = '#ff4646'; ctx.lineWidth = s * 0.14; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(x + s, y + s, s * 1.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, b.overflow)); ctx.stroke();
      }
    }
  }

  // 特效
  for (const f of v.fx) {
    const k = f.age / f.life;
    if (f.type === 'ring') {
      ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = s * 0.08;
      ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), s * (0.5 + k * 1.8), 0, 7); ctx.stroke();
    } else {
      ctx.globalAlpha = 1 - k; ctx.fillStyle = f.color;
      ctx.font = `bold ${Math.round(s * 0.55)}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(f.text, X(f.x), Y(f.y - k * 0.9));
    }
    ctx.globalAlpha = 1;
  }

  // 游標
  if (v.hover >= 0 && v.tool) {
    const [hx, hy] = sim.xy(v.hover);
    ctx.strokeStyle = v.tool === 'erase' ? 'rgba(255,90,90,0.8)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, s * 0.05);
    rrect(ctx, X(hx) + 2, Y(hy) + 2, s - 4, s - 4, s * 0.2); ctx.stroke();
    if ((v.tool === 'hw' || v.tool === 'tun') && v.hwStart >= 0) {
      const [ax, ay] = cxy(sim, v.hwStart);
      ctx.strokeStyle = HW; ctx.setLineDash([s * 0.2, s * 0.2]); ctx.lineWidth = s * 0.12;
      ctx.beginPath(); ctx.moveTo(X(ax), Y(ay)); ctx.lineTo(X(hx + 0.5), Y(hy + 0.5)); ctx.stroke(); ctx.setLineDash([]);
    }
  }
}

function drawCar(ctx, x, y, ang, s, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.fillStyle = 'rgba(255,240,180,0.22)';
  ctx.beginPath(); ctx.moveTo(s * 0.16, -s * 0.07); ctx.lineTo(s * 0.42, -s * 0.15); ctx.lineTo(s * 0.42, s * 0.15); ctx.lineTo(s * 0.16, s * 0.07); ctx.fill();
  ctx.fillStyle = col; rrect(ctx, -s * 0.19, -s * 0.11, s * 0.38, s * 0.22, s * 0.07); ctx.fill();
  ctx.fillStyle = '#fff6c8'; ctx.fillRect(s * 0.13, -s * 0.09, s * 0.05, s * 0.05); ctx.fillRect(s * 0.13, s * 0.04, s * 0.05, s * 0.05);
  ctx.restore();
}
