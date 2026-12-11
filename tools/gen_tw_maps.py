import json, math, sys
W, H = 40, 24
OUT = __import__('os').path.join(__import__('os').path.dirname(__file__), '..', 'maps') + '/'

def blank(): return [['.'] * W for _ in range(H)]
def put(g, x, y, ch):
    if 0 <= x < W and 0 <= y < H: g[y][x] = ch
def river(g, pts, w=2):
    # 沿折線密集取樣，用方塊蓋，保證 4 方向連續
    last = None
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 4) + 1
        for k in range(n + 1):
            x = x0 + (x1 - x0) * k / n; y = y0 + (y1 - y0) * k / n
            cx, cy = int(round(x)), int(round(y))
            if last and abs(cx - last[0]) == 1 and abs(cy - last[1]) == 1: put(g, cx, last[1], '~')  # 斜角相接補成 4 方向連續
            last = (cx, cy)
            for dx in range(w):
                for dy in range(w):
                    put(g, int(round(x - (w - 1) / 2 + dx)), int(round(y - (w - 1) / 2 + dy)), '~')
def ellipse(g, cx, cy, rx, ry, ch='^'):
    for y in range(H):
        for x in range(W):
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1: put(g, x, y, ch)
def rect(g, x0, y0, x1, y1, ch):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): put(g, x, y, ch)
def save(id, name, desc, g, center, theme=None):
    m = {'name': name, 'desc': desc, 'center': center, 'rows': [''.join(r) for r in g]}
    if theme: m['theme'] = theme
    json.dump(m, open(OUT + id + '.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)

# ---------- 台北盆地 ----------
g = blank()
ellipse(g, 17, -2, 15, 5)            # 陽明山（北）
ellipse(g, 39, 10, 4, 8)             # 南港、汐止山區（東）
ellipse(g, 32, 25, 12, 4)            # 木柵、新店山區（東南）
ellipse(g, -1, 13, 3, 7)             # 林口台地（西）
river(g, [(9, 24), (10, 18), (11, 13), (9, 9), (5, 6), (1, 3), (-1, 2)])   # 淡水河
river(g, [(25, 24), (21, 21), (16, 18), (12, 15), (11, 13)])              # 新店溪
river(g, [(40, 7), (33, 6), (28, 9), (23, 6), (16, 7), (10, 8)])         # 基隆河
save('taipei', '台北盆地（簡化）', '四面環山的盆地：北邊陽明山、東南山區；淡水河、新店溪、基隆河把城市切成好幾塊。', g, [19, 13])

# ---------- 台中 ----------
g = blank()
rect(g, 0, 0, 1, H - 1, '~')                         # 台灣海峽
for y in range(H):                                  # 大肚山台地（中間有缺口可過）
    if 10 <= y <= 12: continue
    x0 = 6 + (1 if y > 12 else 0)
    rect(g, x0, y, x0 + 2, y, '^')
ellipse(g, 41, 11, 5, 9)                            # 東邊山腳
river(g, [(40, 3), (30, 2), (20, 3), (11, 1), (2, 0)])       # 大甲溪（北）
river(g, [(40, 20), (30, 21), (20, 20), (12, 22), (2, 22)])  # 烏溪（南）
river(g, [(15, 3), (16, 8), (15, 14), (14, 20)], 1)          # 筏子溪
save('taichung', '台中（簡化）', '西邊大肚山台地擋住海岸（中間有缺口），北有大甲溪、南有烏溪，中間是平坦的台中盆地。', g, [24, 12])

# ---------- 高雄 ----------
g = blank()
for y in range(H): rect(g, 0, y, 4 + (y // 8), y, '~')      # 台灣海峽，越南越寬
rect(g, 7, 13, 8, H - 1, '.')                               # 旗津（細長沙洲）
for y in range(13, H): put(g, 6, y, '~'); put(g, 5, y, '~')
rect(g, 9, 13, 10, H - 1, '~')                              # 高雄港航道
rect(g, 9, 19, 13, H - 1, '~')                              # 港區（南邊較寬）
ellipse(g, 7.5, 8.5, 2.6, 4.2)                              # 壽山
ellipse(g, 18, 1.5, 2.2, 1.4)                               # 半屏山
river(g, [(23, -1), (21, 5), (17, 9), (13, 12), (11, 13)], 1)  # 愛河
river(g, [(37, -1), (36, 8), (37, 16), (36, 24)])           # 高屏溪（東）
save('kaohsiung', '高雄（簡化）', '西邊是海，旗津沙洲和高雄港隔開海岸；壽山在港口北邊，愛河流進港區，東邊是高屏溪。', g, [20, 12])
print('ok')
