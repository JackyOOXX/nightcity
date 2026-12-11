# 用真實地理資料產生城市地圖（寫實版、中等版）
#   水：OpenStreetMap（海岸線、河道面、河流中心線）  山：AWS Terrarium 高程圖磚
#   python tools/real_maps.py            產生全部
#   python tools/real_maps.py taipei     只產生一個城市
#   python tools/real_maps.py taipei --elev   印出每格高度（調山的門檻用）
# 下載的資料存在 tools/.cache（不進版本庫）
import json, math, os, sys, io, urllib.request, urllib.parse
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache'); os.makedirs(CACHE, exist_ok=True)
MAPS = os.path.join(HERE, '..', 'maps')
UA = {'User-Agent': 'nightcity-mapgen/1.0'}

# 範圍：中心經緯度、東西寬 km、南北高 km；mount＝高於幾公尺算山
CITIES = {
    'taipei': dict(name='台北盆地', lat=25.055, lon=121.53, wkm=28, hkm=18, mount=90,
                   desc='淡水河、新店溪、基隆河把盆地切開，北邊陽明山、東南是山區。'),
    'taichung': dict(name='台中', lat=24.16, lon=120.66, wkm=28, hkm=18, mount=None,
                     desc='西邊大肚山台地、東邊山腳，中間是台中盆地，筏子溪、旱溪、大里溪穿過市區。'),
    'kaohsiung': dict(name='高雄', lat=22.64, lon=120.32, wkm=28, hkm=18, mount=60,
                      desc='西邊是海，壽山緊貼海岸、半屏山在北邊，愛河和前鎮河流進港區，東邊是高屏溪（旗津和港道比一格窄，併進海裡）。'),
}
LEVELS = {  # 版本：格子數、河流最短長度（km）、是否平滑
    'real': dict(W=56, H=36, minriver=1.5, smooth=False, tag='寫實', note='照真實地形，一格約 500 公尺。'),
    'mid': dict(W=44, H=28, minriver=6, smooth=True, tag='中等', note='保留主要河流和山，細節精簡。'),
}

def fetch(url, path, data=None):
    p = os.path.join(CACHE, path)
    if not os.path.exists(p):
        urls = [url] + (['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'] if 'overpass' in url else [])
        for k, u in enumerate(urls):  # 伺服器忙時換備用站、等一下再試
            try:
                with urllib.request.urlopen(urllib.request.Request(u, data=data, headers=UA), timeout=180) as r: b = r.read()
                break
            except Exception as ex:
                if k == len(urls) - 1: raise
                print('下載失敗，換站重試：', ex); __import__('time').sleep(15)
        open(p, 'wb').write(b)
    return open(p, 'rb').read()

def bbox(c):
    dlat = c['hkm'] / 111.32; dlon = c['wkm'] / (111.32 * math.cos(math.radians(c['lat'])))
    return c['lat'] - dlat / 2, c['lon'] - dlon / 2, c['lat'] + dlat / 2, c['lon'] + dlon / 2

def osm(id, c):
    s, w, n, e = bbox(c)
    q = f"""[out:json][timeout:120];(
      way["natural"="coastline"]({s-0.05},{w-0.05},{n+0.05},{e+0.05});
      way["waterway"="river"]({s},{w},{n},{e});
      way["natural"="water"]({s},{w},{n},{e});
      relation["natural"="water"]({s},{w},{n},{e});
      way["waterway"="riverbank"]({s},{w},{n},{e});
    );out geom;"""
    b = fetch('https://overpass-api.de/api/interpreter', f'{id}-osm.json', urllib.parse.urlencode({'data': q}).encode())
    return json.loads(b)['elements']

def elev_grid(id, c, W, H, k=4):
    # 每格取 k×k 點的高度平均
    s, w, n, e = bbox(c); z = 12
    def tile_of(lat, lon):
        x = (lon + 180) / 360 * 2 ** z
        y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * 2 ** z
        return x, y
    tiles = {}
    def px(lat, lon):
        x, y = tile_of(lat, lon); tx, ty = int(x), int(y)
        if (tx, ty) not in tiles:
            b = fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png', f'terr-{z}-{tx}-{ty}.png')
            tiles[(tx, ty)] = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(float)
        a = tiles[(tx, ty)]; r, g, bb = a[int((y - ty) * 256), int((x - tx) * 256)]
        return r * 256 + g + bb / 256 - 32768
    out = np.zeros((H, W))
    for j in range(H):
        for i in range(W):
            v = [px(n - (n - s) * (j + (b + 0.5) / k) / H, w + (e - w) * (i + (a + 0.5) / k) / W) for a in range(k) for b in range(k)]
            out[j, i] = sum(v) / len(v)
    return out

def rings(members):
    # 把多段 way 接成封閉環
    segs = [[(p['lon'], p['lat']) for p in m['geometry']] for m in members if m.get('geometry')]
    out = []
    while segs:
        r = segs.pop()
        while r[0] != r[-1]:
            for k, sg in enumerate(segs):
                if sg[0] == r[-1]: r += sg[1:]; segs.pop(k); break
                if sg[-1] == r[-1]: r += sg[::-1][1:]; segs.pop(k); break
            else: break
        if len(r) > 2: out.append(r)
    return out

def length_km(geom):
    L = 0
    for a, b in zip(geom, geom[1:]):
        L += math.hypot((b['lon'] - a['lon']) * 111.32 * math.cos(math.radians(a['lat'])), (b['lat'] - a['lat']) * 111.32)
    return L

def build(id, lv):
    c, L = CITIES[id], LEVELS[lv]
    W, H = L['W'], L['H']; S = 8   # 高解析畫布：每格 8×8 像素
    s, w, n, e = bbox(c)
    P = lambda lon, lat: ((lon - w) / (e - w) * W * S, (n - lat) / (n - s) * H * S)
    els = osm(id, c)
    # 1) 水面：湖、河道面
    img = Image.new('L', (W * S, H * S), 0); d = ImageDraw.Draw(img)
    for el in els:
        t = el.get('tags', {})
        if el['type'] == 'way' and (t.get('natural') == 'water' or t.get('waterway') == 'riverbank') and el.get('geometry'):
            g = el['geometry']
            if g[0] == g[-1]: d.polygon([P(p['lon'], p['lat']) for p in g], fill=255)
        if el['type'] == 'relation':
            for r in rings([m for m in el['members'] if m.get('role') == 'outer']): d.polygon([P(*p) for p in r], fill=255)
            for r in rings([m for m in el['members'] if m.get('role') == 'inner']): d.polygon([P(*p) for p in r], fill=0)
    # 2) 海：畫海岸線當牆，從高程 < 0 的點灌水
    coast = [el for el in els if el.get('tags', {}).get('natural') == 'coastline']
    if coast:
        wall = Image.new('L', (W * S, H * S), 0); dw = ImageDraw.Draw(wall)
        for el in coast: dw.line([P(p['lon'], p['lat']) for p in el['geometry']], fill=128, width=1)
        # OSM 海岸線的方向：左邊是陸地、右邊是海。從每段右側一點點的位置灌水
        evp = np.kron(elev_grid(id, c, W, H, k=2), np.ones((S, S))); bad = []
        for el in coast:
            pts = [P(p['lon'], p['lat']) for p in el['geometry']]
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                sl = math.hypot(x1 - x0, y1 - y0)
                if sl < 1e-6: continue
                sx, sy = (x1 - x0) / sl, (y1 - y0) / sl
                for t in (0.25, 0.5, 0.75):
                    qx, qy = int(x0 + (x1 - x0) * t - sy * 3), int(y0 + (y1 - y0) * t + sx * 3)
                    if 0 <= qx < W * S and 0 <= qy < H * S and wall.getpixel((qx, qy)) == 0:
                        ImageDraw.floodfill(wall, (qx, qy), 77)
                        reg = np.asarray(wall) == 77
                        ok = np.median(evp[reg]) <= 5        # 灌出去的整塊要接近海平面，否則是漏水
                        big = reg.sum() > (W * S) * (H * S) * 0.02          # 大片的是外海，小片的是港區、潟湖
                        ImageDraw.floodfill(wall, (qx, qy), (255 if big else 254) if ok else 30)
                        if not ok: bad.append(int(reg.sum()))
        harbor = (np.asarray(wall) == 254).astype(float).reshape(H, S, W, S).mean(axis=(1, 3))
        sea = np.asarray(wall) == 255
        if bad: print('  擋掉漏水區塊', len(bad), '個')
        img = Image.fromarray(np.maximum(np.asarray(img), sea.astype(np.uint8) * 255))
    a = np.asarray(img).astype(float) / 255
    frac = a.reshape(H, S, W, S).mean(axis=(1, 3))
    water = frac >= 0.45
    if coast: water |= harbor >= 0.2   # 港區很窄：佔兩成就算水，讓港道連得起來
    # 3) 山：每格平均高度超過門檻
    ev = elev_grid(id, c, W, H)
    thr = c['mount'] if c['mount'] is not None else np.percentile(ev[~water], 40) + 90
    mount = (ev > thr) & ~water
    if L['smooth']:
        water = majority(water); mount = majority(mount) & ~water
        water = drop_small(water, 4); mount = drop_small(mount, 4)
    # 4) 河流中心線：保證連續（4 方向相接）
    for el in els:
        t = el.get('tags', {})
        if el['type'] == 'way' and t.get('waterway') == 'river' and el.get('geometry') and length_km(el['geometry']) >= L['minriver']:
            stamp(water, [P(p['lon'], p['lat']) for p in el['geometry']], S)
    mount &= ~water
    rows = [''.join('~' if water[j, i] else '^' if mount[j, i] else '.' for i in range(W)) for j in range(H)]
    # 開局中心：城市中心附近平地最多的 14×9
    best, bc = None, -1
    for cy in range(H // 2 - 4, H // 2 + 5):
        for cx in range(W // 2 - 6, W // 2 + 7):
            x0, y0 = round(cx - 7), round(cy - 4.5)
            flat = sum(rows[y][x] == '.' for y in range(max(0, y0), min(H, y0 + 9)) for x in range(max(0, x0), min(W, x0 + 14)))
            if flat > bc: bc, best = flat, [cx, cy]
    m = {'name': f"{c['name']}（{L['tag']}）", 'desc': c['desc'] + L['note'], 'center': best, 'rows': rows}
    json.dump(m, open(os.path.join(MAPS, f'{id}-{lv}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    return m, ev, thr

def stamp(mask, pts, S):
    H, W = mask.shape; last = None
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) / S * 4) + 1
        for k in range(n + 1):
            x = (x0 + (x1 - x0) * k / n) / S; y = (y0 + (y1 - y0) * k / n) / S
            ci, cj = int(math.floor(x)), int(math.floor(y))
            if not (0 <= ci < W and 0 <= cj < H): last = None; continue
            if last and abs(ci - last[0]) == 1 and abs(cj - last[1]) == 1: mask[last[1], ci] = True
            mask[cj, ci] = True; last = (ci, cj)

def majority(m):
    H, W = m.shape; out = m.copy()
    for j in range(H):
        for i in range(W):
            blk = m[max(0, j - 1):j + 2, max(0, i - 1):i + 2]
            out[j, i] = blk.sum() * 2 > blk.size
    return out

def drop_small(m, k):
    H, W = m.shape; seen = np.zeros_like(m); out = m.copy()
    for j in range(H):
        for i in range(W):
            if m[j, i] and not seen[j, i]:
                q, comp = deque([(j, i)]), []; seen[j, i] = True
                while q:
                    y, x = q.popleft(); comp.append((y, x))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < H and 0 <= xx < W and m[yy, xx] and not seen[yy, xx]: seen[yy, xx] = True; q.append((yy, xx))
                if len(comp) < k:
                    for y, x in comp: out[y, x] = False
    return out

if __name__ == '__main__':
    ids = [a for a in sys.argv[1:] if not a.startswith('--')] or list(CITIES)
    for id in ids:
        for lv in LEVELS:
            m, ev, thr = build(id, lv)
            print(f"{m['name']}  山門檻 {thr:.0f} 公尺  中心 {m['center']}")
            if '--elev' in sys.argv and lv == 'real':
                for row in ev: print(' '.join(f'{int(v):4d}' for v in row[::3]))
