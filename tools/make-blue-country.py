# 青の国（盤を置く場所・2種類目）を作る。続き1230
#   blender -b --factory-startup -P tools/make-blue-country.py -- <出力フォルダ> [幅] [サンプル数]
# 出すもの: blue-country.png（アプリの視点の絵）と blue-country.json（それを映す粗い立体）。
# 環境変数 VIEW=home を付けると、ホームの景色（1600x900・床に7つの光の輪）を blue-country-home.png に描く。
#   🔴 光の輪とカメラの位置は、ホームの7つのキューブ（home-cubes.js）と合わせてある。動かさない。
#   NOBAKE=1 で立体の書き出しを省く（試し描き用）。
# やり方・視点・道具は make-gray-world.py と同じ（先頭の「道具」の所をそのまま読み込んで使う）。
#   objs＝書き出す粗い形（映写幕。絵には写さない）／G＝絵にだけ写る細かい形（材質ごとに1つにまとめる）。
# 盤は国を分ける大壁の上。左（-x）＝貴族の街と崩れた大書庫、右（+x）＝小屋がひしめく街。
# 🔴 遊んでいる時に見えるのは左右の細い帯だけ（地面で x が -6.6〜-12 と 8〜13 のあたり）。見せたい物はそこへ置く。
# 🔴 石は灰色のまま、青いのは屋根と灯りだけ（ユーザーが選んだ案のとおり）。水は色を付けず、暗い水面にする。
import os
_f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "make-gray-world.py")
exec(open(_f, encoding="utf8").read().split("# ---- はるか下の荒野")[0])
random.seed(21)
HOME = os.environ.get("VIEW") == "home"
VSKY = {"dawn": (.62, .40, .46), "newyear": (.7, .44, .24), "noon": (.24, .36, .56), "dusk": (.62, .26, .13), "night": (.022, .04, .10)}[os.environ.get("TIME") or "noon"]  # 勝利の舞台の、地平線の空の色
VIC = os.environ.get("VIEW") == "victory"  # 勝った時の舞台（続き1242）。大壁の上から、街と大書庫を見わたす。1440x810 の blue-victory[-時間].png
# 時間帯（続き1235）。TIME=dawn|noon|dusk|night で同じ街を別の光で描く（何も付けなければ昼）。立体の形はどれも同じ。
#   日は貴族の街（左）から昇り、小屋の街（右）へ沈む。夜は貴族の側だけ明かりが並び、小屋の側は火がいくつか在るだけ。
TIME = os.environ.get("TIME") or "noon"
#        日の強さ, ぼけ, 傾き2つ, 色 / 空の色, 強さ / 遠くの空気 / 光る物 blue win warm fire / 灯り 左, 右 / もやの濃さ
SKY = {
    "dawn": ((6.6, .05, -34, -66, (1.0, .60, .50)), ((.56, .50, .84), .50), (.40, .28, .36), (6, .4, 2.0, 7), (.5, .3), 1.9),
    "newyear": ((9.0, .04, -32, -67, (1.0, .70, .32)), ((.62, .50, .52), .46), (.46, .30, .17), (6, .5, 2.2, 7), (.5, .3), 1.5),  # 初日の出（お正月の朝だけ）
    "noon": ((7.4, .025, -34, -46, (1.0, .96, .90)), ((.40, .54, .80), .62), (.17, .23, .33), (6, .2, 1.6, 8), (.6, .3), .8),
    "dusk": ((10.0, .05, -16, 63, (1.0, .50, .19)), ((.52, .37, .56), .36), (.27, .135, .10), (10, 1.6, 3.2, 14), (1.1, .6), 1),
    "night": ((.5, .04, -26, 24, (.5, .68, 1.0)), ((.12, .2, .46), .17), (.012, .022, .05), (14, 5.0, 1.3, 8), (2.0, .3), .8),
}[TIME]
RISE = HOME and TIME == "newyear"  # ホームの初日の出。日は、キューブの右の空いた所（右の地平線）から昇る
AIR = (.17, .10, .085) if RISE else (.036, .056, .092) if HOME else SKY[2]  # 遠くの空気の色
C, SN, R9 = math.cos, math.sin, math.pi / 2
G = {}
def M(k): return G.setdefault(k, Many())
def loc(x, y, r, u, v): return x + u * C(r) - v * SN(r), y + u * SN(r) + v * C(r)
_eps = random.Random(5)  # 同じ面で重なった箱は真っ黒に写るので、箱ごとに髪の毛ほどずらす
def B(k, x, y, z0, z1, sx, sy, rot=0.0, jag=0.0, top=1.0): e = lambda: _eps.uniform(-.0015, .0015); M(k).box(x + e(), y + e(), z0, z1 + e(), sx + e(), sy + e(), rot, jag, top)
def cone(k, x, y, z, r, h, n=8, r2=0.0, rot=0.0):
    v = [(x + r * C(TAU * i / n + rot), y + r * SN(TAU * i / n + rot), z) for i in range(n)] + [(x + r2 * C(TAU * i / n + rot), y + r2 * SN(TAU * i / n + rot), z + h) for i in range(n)]
    M(k).add(v, [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)] + [tuple(range(n, 2 * n))])
def hip(k, x, y, z, sx, sy, h, r=0.0, rx=.5, ry=0.0):  # 寄棟。ry>0 で上が平らな屋根（腰折れの下の段）
    p = [loc(x, y, r, *q) for q in ((-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy), (-sx * rx, -sy * ry), (sx * rx, -sy * ry), (sx * rx, sy * ry), (-sx * rx, sy * ry))]
    M(k).add([(*q, z) for q in p[:4]] + [(*q, z + h) for q in p[4:]], [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)])
def screen(o, k): o["k"] = k; o.hide_render = True; return o  # 映写幕の1枚
def SB(k, *p, **q): return screen(box(*p, **q), k)
def SC(k, x, y, prof, n=16): return screen(lathe(x, y, prof, n), k)
LIGHTS = []
def glow(x, y, z, e, col, s=.12): LIGHTS.append((x, y, z, e, col, s))
BLUE, WARM = (.16, .42, 1.0), (1.0, .42, .13)
def lamp(x, y, z, h=.42, k="blue"):
    B("iron", x, y, z, z + .05, .035, .035); B("iron", x, y, z, z + h, .011, .011); cone(k, x, y, z + h, .022, .07, 6, .034); cone("iron", x, y, z + h + .07, .046, .04, 6, .004)
def person(x, y, z, k="cloak"):
    s = U(.85, 1.1); cone(k, x, y, z, .05 * s, .15 * s, 7, .022 * s); cone(k, x, y, z + .145 * s, .026 * s, .035 * s, 7, .022 * s)
def tree(x, y, z, s=1.0): cone("tree", x, y, z, .025, .1 * s, 5, .02); cone("tree", x, y, z + .06 * s, .11 * s, .62 * s, 9, .012)
# ================= 盤を載せる石の広間 =================
SB("floor", 0, 0, -.6, -.075, 3.35, 3.35); SB("wall", 0, 0, -1.02, -.6, 3.74, 3.74); SB("wall", 0, 0, -1.62, -1.02, 4.16, 4.16); SB("wall", 0, 0, GROUND, -1.62, 3.9, 3.9)
B("floor", 0, 0, -.6, -.09, 3.33, 3.33); B("floor", 0, 0, -1.02, -.6, 3.68, 3.68); B("wall", 0, 0, -1.62, -1.02, 4.1, 4.1); B("wall", 0, 0, GROUND, -1.62, 3.88, 3.88)
y = -3.34
while y < 3.3:  # 敷石。長さをばらばらにして、カードのマスとまぎらわしくしない
    g = min(U(.42, .72), 3.345 - y); g = g if 3.345 - y - g > .2 else 3.345 - y; x = -3.345
    while x < 3.3:
        w_ = U(.7, 1.6); w_ = w_ if 3.345 - x - w_ > .35 else 3.345 - x; B("floor", x + w_ / 2, y + g / 2, -.2, -.05 - U(0, .012), w_ / 2 - .008, g / 2 - .008, 0, .003); x += w_
    y += g
for q in range(4):
    r = q * R9
    B("gold", *loc(0, 0, r, 0, -3.395), -.6, -.575, 3.4, .012, r)
    for z, d, s in ((-.66, 3.71, .05), (-1.0, 3.72, .035), (-1.1, 4.13, .07), (-1.58, 4.14, .05)): B("trim", *loc(0, 0, r, 0, -d), z - s, z + s * .8, d + .04, .05, r)
    for k in range(-13, 14):
        if abs(k) > 2: B("trim", *loc(0, 0, r, k * .3, -4.06), -1.02, -.8, .03, .03, r); cone("trim", *loc(0, 0, r, k * .3, -4.06), -.98, .05, .1, 8, .028)
    for s_ in (-1, 1): B("trim", *loc(0, 0, r, s_ * 2.4, -4.06), -.81, -.755, 1.72, .055, r); lamp(*loc(0, 0, r, s_ * 1.35, -3.56), -.6, .34)
    for s_ in (-1, 1): B("trim", *loc(0, 0, r, s_ * .68, -4.06), -1.02, -.66, .07, .07, r); cone("trim", *loc(0, 0, r, s_ * .68, -4.06), -.66, .06, .1, 10, .01)
    p = loc(0, 0, r, 3.98, -3.98); B("trim", *p, -1.02, -.62, .13, .13, r); B("trim", *p, -.63, -.58, .16, .16, r); cone("iron", *p, -.58, .09, .1, 8, .05); cone("blue", *p, -.48, .05, .12, 8, .075); cone("iron", *p, -.36, .1, .1, 8, .01); glow(*p, -.4, 9, BLUE)
# ================= 国を分ける大壁 =================
WT = -2.05
for y0, y1 in ((-32, -4.1), (4.1, 48)):
    m = (y0 + y1) / 2; h = (y1 - y0) / 2; SB("wall", 0, m, GROUND, WT, 1.72, h); B("wall", 0, m, GROUND, WT, 1.7, h)
    for s_ in (-1, 1): B("trim", s_ * 1.72, m, WT - .2, WT - .08, .08, h); B("trim", s_ * 1.72, m, WT - 1.7, WT - 1.6, .06, h); B("floor", s_ * 1.62, m, WT, WT + .13, .14, h)
    y = y0 + .3
    while y < y1:
        for s_ in (-1, 1): B("floor", s_ * 1.62, y, WT + .1, WT + .34, .13, .17); B("trim", s_ * 1.62, y, WT + .33, WT + .37, .155, .19)
        y += .56
    y = y0 + 1.1
    while y < y1:
        for s_ in (-1, 1): B("wall", s_ * 1.98, y, GROUND, WT - 1.7, .34, .3, 0, 0, .55); lamp(s_ * 1.3, y, WT, .5)
        y += 2.24
def cone_roof(k, x, y, z, r, h, n=14): cone("trim", x, y, z - .05, r * 1.06, .07, n, r * 1.06); cone(k, x, y, z, r * 1.03, h * .32, n, r * .6); cone(k, x, y, z + h * .32, r * .6, h * .68, n, .012); cone("gold", x, y, z + h * .97, .022, .2, 6, .006)
def windows(x, y, z0, z1, sx, sy, r, step=.24, lit=.62, fh=.36, w=.045, sides=(0, 1, 2, 3)):
    n = max(1, round((z1 - z0) / fh)); dz = (z1 - z0) / n
    for q in sides:
        L_, D = (sx, sy) if q % 2 == 0 else (sy, sx); m = max(1, int(2 * L_ / step)); rr = r + q * R9
        for i in range(m):
            u = (i + .5 - m / 2) * (2 * L_ / m)
            for j in range(n):
                za = z0 + dz * j + dz * .24; zb = za + dz * .5; p = loc(x, y, rr, u, -D)
                B("trim", *p, za - .018, zb + .022, w + .016, .014, rr); B("win" if random.random() < lit else "glass", *loc(x, y, rr, u, -D - .006), za, zb, w, .014, rr)
                B("trim", *loc(x, y, rr, u, -D - .012), za, zb, .004, .012, rr)
def tower(x, y, z, r, h, roof="roof", n=12):
    cone("wall", x, y, z, r, h, n, r * .96); [cone("trim", x, y, z + h * f, r * 1.04, .05, n, r * 1.04) for f in (.45, .78, .97)]
    for i in range(n // 2): t = TAU * i / (n // 2) + .2; [B("win" if random.random() < .7 else "glass", x + C(t) * r * .97, y + SN(t) * r * .97, z + h * f, z + h * f + .2, .02, .035, t) for f in (.55, .84)]
    cone_roof(roof, x, y, z + h, r * 1.12, r * 3.1, n); SC("wall", x, y, [(r, z), (r, z + h)], 10); SC(roof, x, y, [(r * 1.1, z + h), (.05, z + h + r * 3)], 10)
for y in (9.6, 19.5, 31, -11): tower(-1.75, y, GROUND, .62, -GROUND - .9); tower(1.75, y, GROUND, .62, -GROUND - .9); B("wall", 0, y, WT, -.95, 1.5, .42); B("trim", 0, y, -.98, -.9, 1.56, .5); hip("roof", 0, y, -.9, 1.5, .5, .5, 0, .85); B("dark", 0, y - .43, WT, WT + .62, .42, .02)
# ================= 左: 貴族の街 =================
WL = -6.6
SB("pave", -22.6, 14, GROUND, WL, 20.8, 34); B("pave", -22.4, 14, GROUND, WL, 14.9, 34)  # 運河より西の地面
B("water", -4.6, 14, WL - .8, WL - .42, 3.0, 34); B("pave", -7.42, 14, GROUND, WL, .12, 34); B("trim", -7.36, 14, WL, WL + .05, .09, 34)
def bridge(y):
    for i in range(13): f = (i + .5) / 13; X = -7.7 + f * 3.4; h = .5 * SN(math.pi * f); B("floor", X, y, WL - .28 + h, WL + .03 + h, .14, .34); [B("trim", X, y + s_ * .32, WL + h, WL + .2 + h, .14, .03) for s_ in (-1, 1)]
    for s_ in (-1, 1): lamp(-7.55, y + s_ * .36, WL, .5); lamp(-6.0, y + s_ * .3, WL + .5, .4)
for y in (-3.4, 2.2, 7.6, 13.5, 21): bridge(y)
def boat(x, y, r): B("wood", x, y, WL - .44, WL - .3, .1, .34, r, 0, 1.25); B("roof", x, y, WL - .3, WL - .18, .1, .12, r, 0, .8); lamp(*loc(x, y, r, 0, .3), WL - .32, .16)
for x, y, r in ((-6.75, -1.2, .1), (-6.6, 4.4, -.1), (-6.8, 5.6, .05), (-6.7, 10.4, .1), (-6.8, -6, 0)): boat(x, y, r)
y = -9
while y < 30: lamp(-7.62, y, WL, .46); y += .94
def house(x, y, z, r, w, d, h, roof="roof", lit=.62):  # 腰折れ屋根の館。屋根窓・煙突・軒・玄関
    B("wall", x, y, z, z + h, w, d, r); B("trim", x, y, z, z + .09, w + .03, d + .03, r); B("trim", x, y, z + h - .07, z + h + .02, w + .055, d + .055, r); B("trim", x, y, z + h * .37, z + h * .37 + .03, w + .02, d + .02, r)
    windows(x, y, z + .06, z + h - .06, w, d, r, U(.2, .25), lit)
    for su in (-1, 1):
        for sv in (-1, 1): B("trim", *loc(x, y, r, su * w, sv * d), z, z + h, .035, .035, r)
    a = U(.26, .36); hip(roof, x, y, z + h + .02, w + .03, d + .03, a, r, .8, .74); B("trim", x, y, z + h + a, z + h + a + .035, w * .83, d * .77, r); hip(roof, x, y, z + h + a + .03, w * .82, d * .76, U(.12, .24), r, .55 if w > d else .1, 0 if w > d else .55)
    for q in range(4):  # 屋根窓
        L_, D = (w, d) if q % 2 == 0 else (d, w); rr = r + q * R9; m = max(1, int(L_ * 2 / .42))
        for i in range(m):
            u = (i + .5 - m / 2) * (2 * L_ * .84 / m); p = loc(x, y, rr, u, -D * .93); B("trim", *p, z + h + .03, z + h + .22, .062, .07, rr); hip(roof, *p, z + h + .22, .085, .095, .07, rr, 0, 1); B("win" if random.random() < lit else "glass", *loc(x, y, rr, u, -D * .93 - .07), z + h + .06, z + h + .19, .036, .008, rr)
    for i in range(random.randrange(2, 5)): p = loc(x, y, r, random.choice((-.62, .62, 0)) * w, random.choice((-.45, .45)) * d); B("wall2", *p, z + h + a * .5, z + h + a + U(.24, .36), .055, .08, r); B("trim", *p, z + h + a + .3, z + h + a + .335, .07, .095, r)
    p = loc(x, y, r, 0, -d - .07); B("trim", *p, z, z + .05, .16, .1, r); B("dark", *loc(x, y, r, 0, -d - .008), z + .04, z + .3, .055, .01, r); hip("trim", *p, z + .33, .13, .08, .07, r, .05)
    SB("wall", x, y, z, z + h, w, d, r); o = SB(roof, x, y, z + h, z + h + a + .12, w, d, r, top=.72)
def fountain(x, y, z, s=1.0):
    cone("trim", x, y, z, .5 * s, .1, 20, .5 * s); cone("water", x, y, z + .1, .43 * s, .008, 20, .43 * s); cone("trim", x, y, z, .09 * s, .3 * s, 10, .05 * s); cone("trim", x, y, z + .3 * s, .06 * s, .05, 14, .2 * s); cone("water", x, y, z + .3 * s + .05, .17 * s, .006, 14, .17 * s); cone("blue", x, y, z + .3 * s + .05, .03 * s, .12 * s, 6, .01)
def hedge(x, y, z, sx, sy): [B("tree", x + sx * a, y + sy * b, z, z + .1, sx if a == 0 else .03, sy if b == 0 else .03, 0, .015) for a, b in ((-1, 0), (1, 0), (0, -1), (0, 1))]
LX, LY, LR = -10.1, 5.4, 2.25  # 大書庫の中心と半径
def near_lib(x, y, m=0.0): return math.hypot(x - LX, y - LY) < LR + 1.15 + m
z = WL
for ix in range(9):  # 街区: 館の列と中庭。間に道
    for iy in range(12):
        x0 = -9.0 - ix * 3.3; y0 = -8.6 + iy * 3.35; zz = z + max(0, ix - 3) * .22
        if ix > 3: B("pave", x0, y0, z - .2, zz, 1.66, 1.69)
        if near_lib(x0, y0, .7): continue
        kind = (ix * 5 + iy * 3) % 7
        if kind == 2:  # 庭園
            fountain(x0, y0, zz); [hedge(x0 + a * .78, y0 + b * .78, zz, .42, .42) for a in (-1, 1) for b in (-1, 1)]; [tree(x0 + a * .78 + c * .2, y0 + b * .78 + e * .2, zz, U(.75, 1)) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1) for e in (-1, 1)]; [lamp(x0 + a * .3, y0 + b * 1.2, zz) for a in (-1, 1) for b in (-1, 1)]; [person(x0 + U(-1, 1), y0 + U(-.3, .3), zz, "noble") for _ in range(4)]; continue
        if kind == 5:  # 大きな館: コの字と隅の塔
            h = U(1.0, 1.3); house(x0, y0 + .8, zz, 0, 1.2, .4, h); house(x0 - .92, y0 - .25, zz, R9, .62, .3, h * .84); house(x0 + .92, y0 - .25, zz, R9, .62, .3, h * .84); tower(x0 - 1.2, y0 + 1.15, zz, .24, h * 1.25); tower(x0 + 1.2, y0 + 1.15, zz, .24, h * 1.25); fountain(x0, y0 - .25, zz, .7); [tree(x0 + s_ * .4, y0 - .95, zz, .8) for s_ in (-1, 1)]; [lamp(x0 + s_ * .55, y0 - 1.1, zz) for s_ in (-1, 1)]; continue
        for sd in (-1, 1):  # 通りに面した連なる館
            u = -1.3
            while u < 1.2:
                w = min(U(.3, .46), (1.32 - u) / 2)
                if w > .2: house(x0 + u + w, y0 + sd * .78, zz, 0 if sd < 0 else math.pi, w - .012, U(.33, .4), U(.72, 1.12), "roof" if random.random() < .86 else "slate")
                u += 2 * w
        [tree(x0 + U(-1.1, 1.1), y0 + U(-.18, .18), zz, U(.5, .9)) for _ in range(5)]; [lamp(x0 + s_ * 1.52, y0 + b, zz) for s_ in (-1, 1) for b in (-1.1, 0, 1.1)]
        for _ in range(3): person(x0 + U(-1.4, 1.4), y0 - 1.42 + U(-.12, .12), zz, "noble")
# ---- かつての大書庫: 円蓋の手前が崩れ、中の本棚の輪と、まだ消えない青い灯りが見える ----
def arc(k, x, y, z0, z1, r0, r1, t0, t1, n):  # 厚みのある弧の壁
    for i in range(n):
        a_, b_ = t0 + (t1 - t0) * i / n, t0 + (t1 - t0) * (i + 1) / n; v = [(x + r * C(t), y + r * SN(t), zz) for zz in (z0, z1) for r, t in ((r0, a_), (r1, a_), (r1, b_), (r0, b_))]; M(k).add(v, QUADS)
BR0, BR1 = -2.45, -.35  # 崩れた口の向き（視点の側＝手前と盤の側）
def gone(t): t = (t + math.pi) % TAU - math.pi; return BR0 < t < BR1
cone("trim", LX, LY, WL, LR + 1.0, .1, 48, LR + 1.0); cone("floor", LX, LY, WL + .1, LR + .72, .1, 48, LR + .72); cone("floor", LX, LY, WL + .2, LR + .45, .1, 48, LR + .45); LB = WL + .3; LH = 1.75
cone("carpet", LX, LY, LB, .95, .012, 32, .95); arc("gold", LX, LY, LB, LB + .016, .9, .95, 0, TAU, 32)
for i in range(48):
    t0, t1 = TAU * i / 48, TAU * (i + 1) / 48; hh = LH * (U(.1, .42) if gone(t0) else 1) if not (gone(t0) and random.random() < .3) else .06; arc("wall", LX, LY, LB, LB + hh, LR - .12, LR, t0, t1, 1)
    if not gone(t0): arc("trim", LX, LY, LB + LH - .02, LB + LH + .12, LR - .2, LR + .34, t0, t1, 1); B("win" if i % 2 else "trim", LX + C(t0) * LR, LY + SN(t0) * LR, LB + .5, LB + 1.35, .02, .05, t0)
for i in range(28):  # 列柱
    t = TAU * i / 28; p = (LX + C(t) * (LR + .26), LY + SN(t) * (LR + .26)); hh = LH if not gone(t) else U(.12, .9); B("trim", *p, LB - .02, LB + .06, .1, .1, t); cone("trim", *p, LB + .05, .072, hh - .05, 12, .062)
    if not gone(t): B("trim", *p, LB + LH - .1, LB + LH, .1, .1, t)
DZ = LB + LH + .12; DH = 1.7  # 円蓋: 骨組みは残り、屋根の板は手前ほど抜けている
def dp(t, f, r=LR + .05): a_ = f * R9 * .93; return (LX + r * C(a_) * C(t), LY + r * C(a_) * SN(t), DZ + DH * SN(a_))
BN = Vector((C(-1.42) * C(.5), SN(-1.42) * C(.5), SN(.5)))
def bite(t, f, m=0.0):  # 円蓋がえぐれて落ちた所（ふちはぎざぎざ）
    a_ = f * R9 * .93; return Vector((C(t) * C(a_), SN(t) * C(a_), SN(a_))).angle(BN) < 1.0 + m + .13 * SN(t * 7 + f * 9) + .09 * SN(t * 17 + 2)
for i in range(40):
    t0, t1 = TAU * i / 40, TAU * (i + 1) / 40
    for j in range(10):
        f0, f1 = j / 10, (j + 1) / 10; hole = bite((t0 + t1) / 2, (f0 + f1) / 2) or random.random() < .04 or bite((t0 + t1) / 2, (f0 + f1) / 2, .22) and random.random() < .45
        if not hole: q = [dp(t0, f0), dp(t1, f0), dp(t1, f1), dp(t0, f1)]; w_ = [dp(t0, f0, LR - .03), dp(t1, f0, LR - .03), dp(t1, f1, LR - .03), dp(t0, f1, LR - .03)]; M("roof").add(q + w_, QUADS)
for i in range(20):
    t = TAU * i / 20; m_ = U(-.32, -.02)  # 骨は、屋根の板より少し長く突き出て折れている
    for j in range(20):
        if bite(t, (j + .5) / 20, m_): continue
        a_, b_ = Vector(dp(t, j / 20, LR + .07)), Vector(dp(t, (j + 1) / 20, LR + .07)); o_ = Vector((-SN(t), C(t), 0)) * .03; n_ = Vector((C(t), SN(t), .6)).normalized() * -.09; M("trim").add([tuple(v) for v in (a_ - o_, a_ + o_, a_ + o_ + n_, a_ - o_ + n_, b_ - o_, b_ + o_, b_ + o_ + n_, b_ - o_ + n_)], QUADS)
for f in (.33, .62, .93):
    r_ = (LR + .05) * C(f * R9 * .93)
    for i in range(80):
        if not bite(TAU * (i + .5) / 80, f, -.1): arc("trim", LX, LY, DZ + DH * SN(f * R9 * .93) - .04, DZ + DH * SN(f * R9 * .93) + .03, r_ - .07, r_ + .03, TAU * i / 80, TAU * (i + 1) / 80, 1)
for i in range(26): t = U(BR0, BR1); d = U(.9, LR + .75); a_ = U(.12, .34); B("trim" if i % 3 else "roof", LX + C(t) * d, LY + SN(t) * d, (LB if d < LR + .4 else WL + .1) - .02, (LB if d < LR + .4 else WL + .1) + U(.06, .16), a_, U(.04, .1), U(0, 3), .05, .8)  # 落ちた骨と屋根
def shelf(x, y, z, r, L_, h, levels):
    B("wood", x, y, z, z + h, L_, .05, r); [B("wood", *loc(x, y, r, s_ * L_, 0), z, z + h + .02, .016, .085, r) for s_ in (-1, 1)]
    for sd in (-1, 1):
        for j in range(levels):
            zz = z + h * (j + .06) / levels; B("wood", *loc(x, y, r, 0, sd * .06), zz - .012, zz, L_, .035, r); u = -L_ + .02
            while u < L_ - .03:
                w = U(.012, .028)
                if random.random() < .86: B(random.choice(("book1", "book2", "book3", "book4")), *loc(x, y, r, u + w / 2, sd * .068), zz, zz + h / levels * U(.55, .82), w / 2 * .9, .03, r)
                u += w
for ring_, (rr, n) in enumerate(((1.28, 14), (1.72, 20), (2.05, 26))):  # 円に並ぶ本棚
    for i in range(n):
        t = TAU * (i + .5) / n
        if i % (n // 4 + 1) == 0 or (gone(t) and random.random() < .3): continue
        shelf(LX + C(t) * rr, LY + SN(t) * rr, LB, t + R9, math.pi * rr / n * .86, .42 + .3 * ring_, 3 + ring_ * 2)
cone("trim", LX, LY, LB, .3, .16, 16, .24); cone("iron", LX, LY, LB + .16, .05, .2, 8, .12); cone("blue", LX, LY, LB + .36, .13, .16, 6, .0); cone("blue", LX, LY, LB + .36, .13, -.12, 6, .0); glow(LX, LY, LB + .85, 60, BLUE, .3); glow(LX - .9, LY + .9, LB + 1.3, 34, BLUE, .3)
for i in range(520):  # 床に散った本と、崩れた円蓋の石
    t = U(BR0 - .3, BR1 + .3) if i % 3 else U(0, TAU); d = U(.4, LR + .9); x, y = LX + C(t) * d, LY + SN(t) * d; zz = LB if d < LR + .4 else WL + .1; e = i % 4
    if e: a_ = U(.03, .1); B("wall", x, y, zz - .02, zz + a_ * U(.5, 1.3), a_, a_ * U(.5, 1), U(0, 3), a_ * .4, .7)
    else:
        for k in range(random.randrange(1, 5)): B(random.choice(("book1", "book2", "book3", "book4")), x, y, zz + k * .026, zz + k * .026 + .024, .045, .032, U(0, 3))
SC("wall", LX, LY, [(LR + 1.0, WL), (LR + .7, WL + .3), (LR + .2, WL + .31), (LR + .2, DZ)], 28); SC("roof", LX, LY, [((LR + .05) * C(f * R9 / 6), DZ + DH * SN(f * R9 / 6)) for f in range(6)], 28)
for i in range(16): t = TAU * i / 16; lamp(LX + C(t) * (LR + .86), LY + SN(t) * (LR + .86), WL + .1, .4)
# 【続き1235】大書庫を飾る明かり（円蓋の軒と骨・石段のふち）。昼は目立たず、夕方から灯る。乱数は使わない＝ほかの物の並びを変えない
for i in range(56):
    t = TAU * i / 56
    if not gone(t): cone("win", LX + C(t) * (LR + .37), LY + SN(t) * (LR + .37), DZ - .06, .034, .07, 6, .012)
for i in range(0, 20, 2):
    t = TAU * i / 20
    for j in range(1, 20, 2):
        if not bite(t, (j + .5) / 20, -.2): cone("win", *dp(t, (j + .5) / 20, LR + .1), .03, .06, 6, .01)
for i in range(44): t = TAU * i / 44; cone("win", LX + C(t) * (LR + .985), LY + SN(t) * (LR + .985), WL + .1, .026, .06, 6, .012)
if TIME in ("dusk", "night"):
    for i in range(10): t = TAU * i / 10; glow(LX + C(t) * (LR + 1.25), LY + SN(t) * (LR + 1.25), WL + .6, 5 if TIME == "night" else 2.5, (.3, .54, 1.0), .2)
    for y in (-6.5, -3.4, -.6, 2.2, 9.5): glow(-7.9, y, WL + .7, 4 if TIME == "night" else 2, (.3, .54, 1.0), .2)
# ================= 右: 小屋のひしめく街 =================
def gz(x, y): return -9.3 - .1 * max(0, x - 4) + .75 * MN.noise(Vector((x * .19, y * .19, 4))) + .3 * MN.noise(Vector((x * .5, y * .5, 8)))
def slab(n, to, k, d=0):
    x0, x1, y0, y1 = 1.6, 44, -20, 46; v = [(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * j / n, gz(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * j / n) - d) for j in range(n + 1) for i in range(n + 1)]
    f = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    if to is None: M(k).add(v, f)
    else: screen(mesh("slum", v, f, to), k)
slab(34, objs, "mud"); slab(160, None, "mud")
ROOFS = ("tin", "tin2", "wood", "cloth", "thatch", "tin")
def panel(k, a_, b_, c_, d_, t=.018):  # 屋根の1枚（a b が軒、c d が棟）
    n_ = (Vector(b_) - Vector(a_)).cross(Vector(d_) - Vector(a_)); n_ = n_.normalized() * t if n_.length else Vector((0, 0, t)); M(k).add([tuple(Vector(q) - n_) for q in (a_, b_, c_, d_)] + [tuple(Vector(q) + n_) for q in (a_, b_, c_, d_)], QUADS)
def shack(x, y, z, r, sx, sy, h, up=0):
    wk = random.choice(("wood", "mudw", "wood", "wood2", "tin2")); B(wk, x, y, z - (.6 if not up else .02), z + h, sx, sy, r, .01); t = U(.1, .2); e = U(.05, .09)
    [B("wood2", *loc(x, y, r, a_ * sx, b_ * sy), z - .4, z + h, .016, .016, r) for a_ in (-1, 1) for b_ in (-1, 1)]
    one = random.random() < .35  # 片流れ／切妻。どちらも、つぎはぎの板で葺く
    for sd in ((-1,) if one else (-1, 1)):
        n = random.randrange(2, 5); u = -sx - e
        for i in range(n):
            w = (2 * sx + 2 * e) / n; lap = U(0, .03); y0 = sd * (sy + e + U(-.02, .03)); y1 = (sy + e) if one else -sd * .012; z0, z1 = z + h - .02, z + h + (t * 1.1 if one else t); j_ = U(-.012, .012)
            q = [(*loc(x, y, r, a_, b_), c_) for a_, b_, c_ in ((u - lap, y0, z0 + j_), (u + w + lap, y0, z0 + j_), (u + w + lap, y1, z1 + j_), (u - lap, y1, z1 + j_))]; panel(random.choice(ROOFS), *q, t=.008); u += w
        if random.random() < .5: p = loc(x, y, r, U(-.6, .6) * sx, sd * sy * U(.3, .8)); B(random.choice(ROOFS), *p, z + h + .02, z + h + t * .8, U(.05, .09), U(.04, .08), r + U(-.3, .3), .02)
    if not one: [M(wk).add([(*loc(x, y, r, s_ * sx, v), zq) for v, zq in ((-sy, z + h - .01), (sy, z + h - .01), (0, z + h + t - .01))], [(0, 1, 2) if s_ > 0 else (0, 2, 1)]) for s_ in (-1, 1)]
    if random.random() < .62: u = U(-.5, .5) * sx; p = loc(x, y, r, u, -sy - .004); B("wood2", *p, z + h * .28, z + h * .74, .058, .008, r); B("warm" if random.random() < .72 else "dark", *loc(x, y, r, u, -sy - .01), z + h * .33, z + h * .69, .043, .007, r)
    if random.random() < .4: p = loc(x, y, r, U(-.6, .6) * sx, -sy - .005); B("dark", *p, z, z + h * .66, .05, .008, r)
    if random.random() < .3: p = loc(x, y, r, U(-.6, .6) * sx, U(-.5, .5) * sy); cone("iron", *p, z + h, .02, t + U(.12, .24), 7, .02); cone("iron", *p, z + h + t + .16, .036, .03, 7, .006)
    if random.random() < .22: u0 = U(-.4, .2) * sx; q = [(*loc(x, y, r, a_, b_), c_) for a_, b_, c_ in ((u0, -sy - .2, z + h * .62), (u0 + .24, -sy - .2, z + h * .6), (u0 + .24, -sy, z + h * .82), (u0, -sy, z + h * .84))]; panel("cloth", *q, t=.004)
    return z + h + t
def line_wash(p, q, z0, z1):  # 洗濯物の綱
    n = 9; pts = [(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, z0 + (z1 - z0) * i / n - .1 * SN(math.pi * i / n)) for i in range(n + 1)]; r = math.atan2(q[1] - p[1], q[0] - p[0])
    for a_, b_ in zip(pts, pts[1:]):
        c_ = [(k + l) / 2 for k, l in zip(a_, b_)]; B("dark", c_[0], c_[1], c_[2] - .003, c_[2] + .003, math.dist(a_[:2], b_[:2]) / 2, .003, r)
        if random.random() < .7: B(random.choice(("cloth", "cloth2", "cloth")), c_[0], c_[1], c_[2] - U(.08, .17), c_[2], U(.03, .055), .004, r)
AQ0, AQA = (3.4, 5.2), .1  # 昔の水道橋: 大壁から右奥へ。途中で落ちている
def aq(d, o=0.0): return loc(*AQ0, AQA, d, o)
AZ = -5.0; AW = 1.7; broken = {5, 6}
for i in range(20):
    d = i * AW
    if i in broken: continue
    p = aq(d); h_ = AZ if i not in (4, 7) else AZ - U(.7, 1.6); B("wall2", *p, GROUND + 3, h_ - .5, .26, .36, AQA, .05); B("trim", *p, h_ - .86, h_ - .76, .3, .4, AQA); SB("wall2", *p, GROUND + 3, h_ - .5, .26, .36, AQA)
    if i + 1 in broken or i in (4, 7) and i != 7: continue
    for j in range(11): a_ = math.pi * (j + .5) / 11; B("wall2", *aq(d + AW / 2 - C(a_) * AW * .36), AZ - .78 + SN(a_) * AW * .33, AZ - .1, AW * .047, .33, AQA, .008)
    B("wall2", *aq(d + AW / 2), AZ - .16, AZ, AW / 2, .36, AQA); [B("wall2", *aq(d + AW / 2, s_ * .31), AZ, AZ + .15, AW / 2, .05, AQA, .03) for s_ in (-1, 1)]; SB("wall2", *aq(d + AW / 2), AZ - .5, AZ, AW / 2, .36, AQA)
    if random.random() < .75 and i < 14: shack(*aq(d + AW * U(.3, .7)), AZ + .02, AQA + U(-.08, .08), U(.2, .3), .19, U(.26, .4), 1)
for i in range(150): d = 5.4 * AW + random.gauss(0, 1.1); x, y = aq(d, random.gauss(-.3, .7)); a_ = U(.05, .28); z = gz(x, y); B("wall2", x, y, z - .1, z + a_ * U(.7, 1.6), a_, a_ * U(.6, 1), U(0, 3), a_ * .35, .75)  # 落ちた橋の石
PL = (10.6, 1.5)  # 焚き火の広場
SP = .8
for iy in range(46):
    for ix in range(44):
        x = 2.6 + ix * SP + U(-.1, .1); y = -13 + iy * SP * 1.02 + U(-.1, .1)
        if x < 4.05 and abs(y) < 4.2: continue
        wx = x + 1.1 * MN.noise(Vector((x * .22, y * .22, 1))); wy = y + 1.1 * MN.noise(Vector((x * .22, y * .22, 6)))
        if (wx % 4.1) < .66 or (wy % 4.9) < .6: continue  # 曲がった路地
        if math.hypot(x - PL[0], (y - PL[1])) < 1.15: continue
        if y < 26 or random.random() < .8:
            r = .55 * MN.noise(Vector((x * .15, y * .15, 2))) + U(-.12, .12) + (R9 if random.random() < .4 else 0); z = gz(x, y); s = U(.88, 1.14); zt = shack(x, y, z, r, U(.27, .37) * s, U(.23, .31) * s, U(.3, .5) * s)
            if random.random() < .26: B("wood", x, y, zt - .1, zt - .06, .3, .26, r); zt = shack(x + U(-.05, .05), y + U(-.05, .05), zt - .06, r + U(-.2, .2), U(.18, .25), U(.16, .21), U(.26, .38), 1)  # 継ぎ足した2階
        if random.random() < .1 and y < 18: line_wash((x, y), (x + U(.7, 1.3) * random.choice((-1, 1)), y + U(-.7, .7)), gz(x, y) + .72, gz(x, y) + U(.6, .8))
for i in range(900):  # 路地の樽・木箱・桶・人・灯り
    x, y = U(4.5, 24), U(-9, 20); wx = x + 1.1 * MN.noise(Vector((x * .22, y * .22, 1))); wy = y + 1.1 * MN.noise(Vector((x * .22, y * .22, 6)))
    if not ((wx % 4.1) < .6 or (wy % 4.9) < .54): continue
    z = gz(x, y); e = random.random()
    if e < .3: B(random.choice(("wood", "wood2")), x, y, z - .02, z + U(.06, .13), U(.04, .07), U(.04, .07), U(0, 3))
    elif e < .48: cone("wood2", x, y, z - .02, .045, .07, 9, .055); cone("wood2", x, y, z + .05, .055, .07, 9, .043)
    elif e < .84: person(x, y, z, random.choice(("cloak", "cloak", "cloth")))
    else: B("wood2", x, y, z, z + .36, .011, .011); cone("warm", x + .04, y, z + .28, .022, .06, 6, .016)
for (x, y, e) in ((*PL, 170), (9.2, -3.2, 85), (12.4, 6.4, 95), (14.2, -1.4, 80), (8.9, 8.4, 85), (16.4, 3.6, 95), (12.5, 11.5, 110), (13, -5.6, 80), (19.5, 10, 110), (8.6, -7.2, 80), (7.4, 13, 95), (10.4, 4.3, 70), (16.6, 8, 90), (11.6, -1.9, 60)):  # 焚き火
    z = gz(x, y); [B("wood2", x + C(t) * .07, y + SN(t) * .07, z, z + .07, .09, .014, t) for t in (0, 1.05, 2.1)]; cone("fire", x, y, z + .03, .07, .2, 7, .01); cone("fire", x + .04, y - .02, z + .03, .04, .13, 6, .005); [B("wall2", x + C(t) * .15, y + SN(t) * .15, z - .02, z + .05, .03, .03, t, .01) for t in [k * .7 for k in range(9)]]; glow(x, y, z + .32, e, WARM, .1)
    for k in range(7 if e > 40 else 4): t = U(0, TAU); d = U(.3, .55); person(x + C(t) * d, y + SN(t) * d, z)
for i in range(44):  # 大壁の足もとに寄りかかる小屋
    x = 2.5 + abs(random.gauss(0, .5)); y = random.choice((U(4.6, 34), U(-15, -4.6))); shack(x, y, U(-8.8, -5.6), U(-.1, .1), U(.2, .3), U(.18, .26), U(.28, .42))
if HOME or VIC:  # ホームと勝利の舞台だけに見える、遠くの街
    def rise(x, y): return WL + 5.2 * max(0, min(1, (y - 26) / 62)) * max(0, min(1, (-x - 8) / 30))  # 貴族の街は丘を登る
    B("pave", -62, 106, -10, WL - .03, 58.4, 68); B("mud", 62, 110, -14, -11.8, 59, 66)
    y = 29.0
    while y < 128:
        st = 1.5 + (y - 29) * .022; x = -5.2 - U(0, st)
        while x > -14 - y * .95:
            z = rise(x, y); a_ = U(.42, .6) * st / 1.5; b_ = U(.34, .5) * st / 1.5; hh = U(.8, 1.9) * (st / 1.5) ** .5; r = U(-.1, .1); e = random.random()
            B("wall", x, y, z - 3, z + hh, a_, b_, r); hip("roof" if e < .86 else "slate", x, y, z + hh, a_ * 1.06, b_ * 1.06, U(.35, .7) * st / 1.5, r, .4)
            for _ in range(3): B("win", *loc(x, y, r, U(-.75, .75) * a_, -b_ - .01), z + hh * U(.25, .7), z + hh * U(.72, .85), .05 * st, .012, r)
            if e < .06: cone("wall", x, y, z, .3 * st / 1.5, hh * 2.1, 10, .27 * st / 1.5); cone("roof", x, y, z + hh * 2.1, .4 * st / 1.5, 1.5 * st / 1.5, 10, .01)
            x -= st * U(.8, 1.25)
        y += st * 1.05
    PX, PY = -37, 84; PZ = rise(PX, PY)  # 丘の上の館。いちばん高い所に、貴族が住む
    for dx, dy, w_, d_, hh in ((0, 0, 5, 2.2, 4.4), (-6.4, .6, 2.6, 2, 3.4), (6.4, .6, 2.6, 2, 3.4), (0, 1.5, 2.1, 1.8, 6.6)): B("wall", PX + dx, PY + dy, PZ - 4, PZ + hh, w_, d_); hip("roof", PX + dx, PY + dy, PZ + hh, w_ * 1.04, d_ * 1.08, 1.5, 0, .7); [B("win", PX + dx + w_ * u, PY + dy - d_ - .02, PZ + hh * v, PZ + hh * v + .5, .13, .02) for u in (-.8, -.55, -.3, 0, .3, .55, .8) for v in (.3, .62)]
    for dx, hh, r_ in ((-9.4, 5.4, .8), (-3.7, 7.6, .7), (3.7, 7.6, .7), (9.4, 5.4, .8), (0, 9.4, 1.0)): cone("wall", PX + dx, PY - .6, PZ - 3, r_, hh + 3, 14, r_ * .94); cone("trim", PX + dx, PY - .6, PZ + hh - .2, r_ * 1.15, .3, 14, r_ * 1.15); cone("roof", PX + dx, PY - .6, PZ + hh + .1, r_ * 1.3, r_ * 3.4, 14, .02)
    y = 40.0
    while y < 124:  # 右は、低い小屋がどこまでも
        st = .95 + (y - 40) * .02; x = 4.6 + U(0, st)
        while x < 16 + y * .95:
            hh = U(.4, .75) * st; r = U(-.6, .6); a_, b_ = U(.34, .46) * st, U(.28, .4) * st; z = -11.8 + 1.1 * MN.noise(Vector((x * .06, y * .06, 3)))
            B(random.choice(("wood", "mudw", "tin2", "wood2")), x, y, z - 1.5, z + hh, a_, b_, r); hip(random.choice(("tin", "tin2", "thatch", "wood")), x, y, z + hh, a_ * 1.15, b_ * 1.2, U(.1, .24) * st, r, .8)
            if random.random() < .3: B("warm", *loc(x, y, r, 0, -b_ - .03), z + hh * .3, z + hh * .8, .07 * st, .02, r)
            x += st * U(.85, 1.3)
        y += st * .95
# ================= 材質 =================
def material(name, col, var=.2, rough=.75, kind="", metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; n = nt.nodes; L = nt.links; b = n["Principled BSDF"]; out = n["Material Output"]; geo = n.new("ShaderNodeNewGeometry"); POS, NOR = geo.outputs["Position"], geo.outputs["Normal"]
    def ma(op, *q):
        x = n.new("ShaderNodeMath"); x.operation = op
        for i, k in enumerate(q):
            if isinstance(k, (int, float)): x.inputs[i].default_value = k
            else: L.new(k, x.inputs[i])
        return x.outputs[0]
    def rng(s, *q):
        x = n.new("ShaderNodeMapRange"); x.interpolation_type = "SMOOTHSTEP"
        for i, k in enumerate(q): x.inputs[i + 1].default_value = k
        L.new(s, x.inputs[0]); return x.outputs[0]
    def sep(s): x = n.new("ShaderNodeSeparateXYZ"); L.new(s, x.inputs[0]); return x.outputs
    def com(*q):
        x = n.new("ShaderNodeCombineXYZ")
        for i, k in enumerate(q):
            if isinstance(k, (int, float)): x.inputs[i].default_value = k
            else: L.new(k, x.inputs[i])
        return x.outputs[0]
    def noise(sc, de, ro=.6, vec=None): x = n.new("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = sc; x.inputs["Detail"].default_value = de; x.inputs["Roughness"].default_value = ro; L.new(vec or POS, x.inputs["Vector"]); return x.outputs[0]
    P_, N_ = sep(POS), sep(NOR)
    if emit: b.inputs["Base Color"].default_value = (0, 0, 0, 1); b.inputs["Emission Color"].default_value = (*col, 1); L.new(ma("MULTIPLY", rng(geo.outputs["Random Per Island"], 0, 1, .45, 1.35), emit), b.inputs["Emission Strength"])
    else:
        ax, ay, az = (ma("ABSOLUTE", N_[i]) for i in range(3)); side = ma("GREATER_THAN", ax, ay); flat = ma("GREATER_THAN", az, .92 if kind != "tile" else 2)
        u = ma("ADD", ma("MULTIPLY", P_[1], side), ma("MULTIPLY", P_[0], ma("SUBTRACT", 1, side))); vv = ma("ADD", ma("MULTIPLY", P_[1], flat), ma("MULTIPLY", P_[2], ma("SUBTRACT", 1, flat))); u = ma("ADD", ma("MULTIPLY", P_[0], flat), ma("MULTIPLY", u, ma("SUBTRACT", 1, flat)))
        big, mid, fine = noise(.7, 6), noise(4.2, 7, .66), noise(26, 5, .7); f = ma("MULTIPLY", rng(big, .3, .7, 1 - var, 1 + var), rng(mid, .3, .7, 1 - var * 1.1, 1 + var)); f = ma("MULTIPLY", f, rng(fine, .3, .7, .86, 1.12)); f = ma("MULTIPLY", f, rng(geo.outputs["Random Per Island"], 0, 1, 1 - var, 1 + var)); hgt = ma("ADD", ma("MULTIPLY", mid, .5), ma("MULTIPLY", fine, .25))
        BR = {"block": (.34, .13, .006, .8), "pave": (.3, .15, .007, .7), "tile": (.055, .036, .0035, .95), "plank": (.7, .05, .005, .8), "mudbrick": (.13, .055, .006, .6)}.get(kind)
        if BR:
            br = n.new("ShaderNodeTexBrick"); L.new(com(u, vv, 0), br.inputs["Vector"]); br.inputs["Scale"].default_value = 1; br.inputs["Brick Width"].default_value, br.inputs["Row Height"].default_value, br.inputs["Mortar Size"].default_value = BR[:3]; br.inputs["Mortar Smooth"].default_value = .4; br.inputs["Color1"].default_value = (.74,) * 3 + (1,); br.inputs["Color2"].default_value = (1.2,) * 3 + (1,); br.inputs["Mortar"].default_value = (.42,) * 3 + (1,)
            bw = n.new("ShaderNodeRGBToBW"); L.new(br.outputs["Color"], bw.inputs[0]); f = ma("MULTIPLY", f, bw.outputs[0]); hgt = ma("ADD", hgt, ma("MULTIPLY", br.outputs["Fac"], -BR[3]))
        if kind == "wave": w_ = ma("SINE", ma("MULTIPLY", u, 120)); hgt = ma("ADD", hgt, ma("MULTIPLY", w_, .5)); f = ma("MULTIPLY", f, rng(w_, -1, 1, .7, 1.15))  # 波板
        if kind in ("block", "wave", "mudbrick"):  # 雨だれの汚れ
            st = noise(5, 4, .6, com(P_[0], P_[1], ma("MULTIPLY", P_[2], .1))); f = ma("MULTIPLY", f, ma("ADD", ma("MULTIPLY", rng(st, .42, .66, 0, 1), -.38), 1))
        if kind in ("block", "stone", "pave"):  # 角の摩耗: 明るく削れた縁
            bv = n.new("ShaderNodeBevel"); bv.samples = 3; bv.inputs[0].default_value = .018; dt = n.new("ShaderNodeVectorMath"); dt.operation = "DOT_PRODUCT"; L.new(bv.outputs[0], dt.inputs[0]); L.new(NOR, dt.inputs[1]); f = ma("ADD", f, ma("MULTIPLY", rng(dt.outputs["Value"], .995, .8, 0, 1), .32))
        f = ma("MULTIPLY", f, rng(N_[2], .1, .9, .86, 1.1)); vm = n.new("ShaderNodeVectorMath"); vm.operation = "SCALE"; vm.inputs[0].default_value = col; L.new(f, vm.inputs["Scale"]); L.new(vm.outputs[0], b.inputs["Base Color"])
        bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .55 if kind != "water" else .12; bp.inputs["Distance"].default_value = .014 if kind != "water" else .02; L.new(noise(7, 3) if kind == "water" else hgt, bp.inputs["Height"]); L.new(bp.outputs[0], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    # 霧: 遠いほど・低いほど。流れるむらを付ける
    ln = n.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(POS, ln.inputs[0]); right = rng(P_[0], 1, 9, .06, .16); low = ma("MULTIPLY", rng(P_[2], -7.6, -10.6, 0, 1), right); fog = ma("MULTIPLY", ma("MAXIMUM", low, rng(ln.outputs["Value"], *((24, 125, 0, .93) if HOME or VIC else (19, 52, 0, .96)))), rng(noise(.16, 4), .34, .66, .55, 1.2)); fog = ma("MINIMUM", fog, .97)
    e = n.new("ShaderNodeEmission"); e.inputs[0].default_value = (*AIR, 1); ms = n.new("ShaderNodeMixShader"); L.new(fog, ms.inputs[0]); L.new(b.outputs[0], ms.inputs[1]); L.new(e.outputs[0], ms.inputs[2]); L.new(ms.outputs[0], out.inputs[0]); return m
DEF = dict(floor=((.27, .28, .305), .14, .62, "stone"), wall=((.33, .345, .375), .14, .72, "block"), wall2=((.2, .2, .205), .22, .85, "block"), trim=((.37, .385, .415), .1, .55, "stone"), pave=((.2, .21, .235), .16, .55, "pave"), roof=((.04, .135, .4), .24, .4, "tile"), slate=((.07, .1, .16), .25, .45, "tile"), carpet=((.02, .07, .25), .12, .95, ""),
  water=((.006, .01, .016), 0, .05, "water"), glass=((.02, .03, .05), .1, .12, ""), dark=((.018, .018, .022), .2, .7, ""), iron=((.03, .032, .038), .2, .42, "", .7), gold=((.5, .35, .13), .12, .32, "", .9), tree=((.028, .042, .045), .3, .95, ""), noble=((.05, .09, .2), .3, .8, ""), cloak=((.05, .045, .042), .4, .95, ""),
  mud=((.085, .072, .062), .35, .9, ""), mudw=((.24, .205, .17), .25, .95, "mudbrick"), wood=((.155, .105, .072), .35, .88, "plank"), wood2=((.085, .06, .044), .35, .9, "plank"), tin=((.2, .205, .215), .35, .55, "wave", .2), tin2=((.23, .115, .068), .35, .75, "wave", .15), thatch=((.22, .175, .11), .35, .97, "plank"), cloth=((.34, .31, .27), .35, .95, ""), cloth2=((.055, .075, .13), .3, .95, ""),
  book1=((.03, .085, .23), .4, .7, ""), book2=((.12, .1, .085), .4, .7, ""), book3=((.2, .185, .16), .3, .7, ""), book4=((.05, .05, .075), .4, .7, ""))
MT = {k: material(k, *v) for k, v in DEF.items()}
for k, c_, e_ in (("blue", BLUE, SKY[3][0]), ("win", (.3, .54, 1.0), SKY[3][1]), ("warm", (1.0, .47, .15), SKY[3][2]), ("fire", (1.0, .36, .07), SKY[3][3])): MT[k] = material(k, c_, emit=e_)
for k, m in G.items(): m.done(k).data.materials.append(MT[k])
for o in objs: o.data.materials.append(MT[o["k"]])
def mist(z, x0, x1, y0, y1, a_, seed):  # 低くただよう煙と霧
    o = mesh("mist", [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], det); m = bpy.data.materials.new("mist"); m.use_nodes = True; nt = m.node_tree; n = nt.nodes; L = nt.links; n.clear(); g = n.new("ShaderNodeNewGeometry"); mp = n.new("ShaderNodeMapping"); mp.inputs["Location"].default_value = (seed, seed, 0); mp.inputs["Scale"].default_value = (.24, .4, 1); L.new(g.outputs["Position"], mp.inputs[0]); t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = 1; t.inputs["Detail"].default_value = 7; t.inputs["Distortion"].default_value = .7; L.new(mp.outputs[0], t.inputs["Vector"]); r = n.new("ShaderNodeMapRange"); r.interpolation_type = "SMOOTHSTEP"
    for i, k in enumerate((.46, .78, 0, min(.8, a_ * SKY[5]))): r.inputs[i + 1].default_value = k
    L.new(t.outputs[0], r.inputs[0]); tr = n.new("ShaderNodeBsdfTransparent"); d = n.new("ShaderNodeBsdfDiffuse"); d.inputs[0].default_value = (.5, .52, .56, 1); ms = n.new("ShaderNodeMixShader"); L.new(r.outputs[0], ms.inputs[0]); L.new(tr.outputs[0], ms.inputs[1]); L.new(d.outputs[0], ms.inputs[2]); ou = n.new("ShaderNodeOutputMaterial"); L.new(ms.outputs[0], ou.inputs[0]); o.data.materials.append(m); o.visible_shadow = False
mist(-8.3, 4.3, 40, -16, 44, .22, 3); mist(-7.4, 9, 40, 2, 44, .16, 17); mist(-6.0, -40, -4.2, 9, 44, .22, 31)
if HOME:  # 床の7つの光の輪（真ん中が赤、右手前から 橙・黄・緑・青・桃・紫）
    CT = [(1, .05, .1), (1, .36, .03), (1, .78, .08), (.06, .72, .25), (.04, .6, .85), (1, .42, .66), (.52, .2, .9)]
    RING = [(0, 0), (1.85, -1.95), (3.05, .9), (2.2, 2.6), (-2.2, 2.6), (-3.05, .9), (-1.85, -1.95)]
    def strip(pts, w, k):
        v, f_ = [], []
        for i, p in enumerate(pts):
            a_, b_ = Vector(pts[max(0, i - 1)]), Vector(pts[min(len(pts) - 1, i + 1)]); d = (b_ - a_).normalized(); n_ = Vector((-d.y, d.x)); p = Vector(p); v += [(*(p + n_ * w), .012), (*(p - n_ * w), .012)]
            if i: q = 2 * i; f_.append((q - 2, q - 1, q + 1, q))
        M(k).add(v, f_)
    def bow(r, a_, b_, n_=40, x=0, y=0): return [(x + C(a_ + (b_ - a_) * i / n_) * r, y + SN(a_ + (b_ - a_) * i / n_) * r) for i in range(n_ + 1)]
    G = {}
    for i, (x, y) in enumerate(RING):
        k = f"ring{i}"; MT[k] = material(k, [.12 + .88 * v for v in CT[i]], emit=3.4)
        if i:
            a_ = math.atan2(y, x); u = Vector((x, y)).normalized(); strip([u * .98, u * (Vector((x, y)).length - .62)], .017, k); strip(bow(.98, a_ - .5, a_ + .5), .02, k); strip(bow(2.05, a_ - .33, a_ + .33), .012, k); strip(bow(.6, 0, TAU, 60, x, y), .02, k); strip(bow(.5, 0, TAU, 60, x, y), .008, k)
        else: strip(bow(.84, 0, TAU, 80), .024, k); strip(bow(.72, 0, TAU, 80), .009, k)
        glow(x, y - .1, .62 if i == 0 else .3, 75 if i == 0 else 30, CT[i], .2)
    for k, m in G.items(): m.done(k).data.materials.append(MT[k])
# ================= 光・カメラ =================
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = (*SKY[1][0], 1); bg.inputs[1].default_value = .2 if HOME else SKY[1][1]
def sun_(e, ang, rx, ry, col): q = bpy.data.lights.new("s", "SUN"); q.energy = e; q.angle = ang; q.color = col; o = bpy.data.objects.new("s", q); o.rotation_euler = (math.radians(rx), math.radians(ry), 0); S.collection.objects.link(o)
if RISE:
    SUN = Vector((SN(math.radians(23.4)) * C(math.radians(3.6)), C(math.radians(23.4)) * C(math.radians(3.6)), -SN(math.radians(3.6)))); q = bpy.data.lights.new("rise", "SUN"); q.energy = 2.3; q.angle = .03; q.color = (1.0, .62, .26); o = bpy.data.objects.new("rise", q); o.rotation_euler = Vector((-SUN.x, -SUN.y, -.17)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
sun_(.5 if RISE else 1.7 if HOME else SKY[0][0], *SKY[0][1:]); sun_(.3 if TIME == "noon" else .12, .6, 38, 40, (.6, .75, 1.0))  # 左奥からの低い日。大壁の影が右の街に落ちる
for x, y, z, e, col, s in LIGHTS: q = bpy.data.lights.new("p", "POINT"); q.energy = e * SKY[4][x > 0]; q.color = col; q.shadow_soft_size = s; o = bpy.data.objects.new("p", q); o.location = (x, y, z); S.collection.objects.link(o)
cd = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cd); S.collection.objects.link(co); S.camera = co
co.location = CAM; co.rotation_euler = (math.radians(PITCH), 0, 0); cd.sensor_width = 36; cd.lens = 36 * P / (SW * OVER); cd.shift_y = -(SH / 2 - AX) / (SW * OVER); cd.clip_end = 200
if HOME or VIC:
    if HOME: co.location = (0, -8.441, 2.293); co.rotation_euler = (math.radians(90 - 5.26), 0, 0); cd.lens = 23.94; cd.shift_y = 0
    # 空: 重く曇った夜明け前。上ほど暗い（題字とキューブを読みやすく）。照らす光は今までどおり一様
    n = w.node_tree.nodes; L = w.node_tree.links; tc = n.new("ShaderNodeTexCoord"); sp = n.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Generated"], sp.inputs[0]); mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.6, 1.6, 7); L.new(tc.outputs["Generated"], mp.inputs[0]); nz = n.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1.7; nz.inputs["Detail"].default_value = 9; nz.inputs["Distortion"].default_value = .5; L.new(mp.outputs[0], nz.inputs["Vector"])
    def mr(s, *q):
        x = n.new("ShaderNodeMapRange"); x.interpolation_type = "SMOOTHSTEP"
        for i, k in enumerate(q): x.inputs[i + 1].default_value = k
        L.new(s, x.inputs[0]); return x.outputs[0]
    mu = n.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; L.new(mr(sp.outputs[2], 0, .5, 1, .16), mu.inputs[0]); L.new(mr(nz.outputs[0], .34, .7, .55, 1.25), mu.inputs[1]); b2 = n.new("ShaderNodeBackground"); b2.inputs[0].default_value = (*(VSKY if VIC else AIR), 1); L.new(mu.outputs[0], b2.inputs[1])
    if RISE:  # 日の丸い光・そのまわりの金・雲のふち
        dt = n.new("ShaderNodeVectorMath"); dt.operation = "DOT_PRODUCT"; L.new(tc.outputs["Generated"], dt.inputs[0]); dt.inputs[1].default_value = SUN; ca = lambda d: C(math.radians(d))
        def lit(src, col, e): b = n.new("ShaderNodeBackground"); b.inputs[0].default_value = (*col, 1); L.new(src, b.inputs[1]); b.inputs[1].default_value = e; return b.outputs[0]
        def mul(p, q_): x = n.new("ShaderNodeMath"); x.operation = "MULTIPLY"; L.new(p, x.inputs[0]); (L.new(q_, x.inputs[1]) if not isinstance(q_, (int, float)) else setattr(x.inputs[1], "default_value", q_)); return x.outputs[0]
        def add(p, q_): x = n.new("ShaderNodeAddShader"); L.new(p, x.inputs[0]); L.new(q_, x.inputs[1]); return x.outputs[0]
        cl = mr(nz.outputs[0], .36, .66, .35, 1.5); low = mr(sp.outputs[2], -.02, .3, 1, 0); b2.inputs[0].default_value = (.05, .06, .13, 1)  # 空の上の方は、まだ夜の藍色
        sky = add(lit(mul(mr(dt.outputs["Value"], ca(58), ca(3), 0, .62), mul(cl, low)), (1.0, .42, .13), 1), lit(mul(mr(dt.outputs["Value"], ca(15), ca(1.6), 0, .75), cl), (1.0, .66, .28), 1)); sky = add(sky, lit(mr(dt.outputs["Value"], ca(2.1), ca(1.8), 0, 9), (1.0, .82, .5), 1))
        ad = n.new("ShaderNodeAddShader"); L.new(b2.outputs[0], ad.inputs[0]); L.new(sky, ad.inputs[1]); b2 = ad
    lp = n.new("ShaderNodeLightPath"); ms = n.new("ShaderNodeMixShader"); L.new(lp.outputs["Is Camera Ray"], ms.inputs[0]); L.new(bg.outputs[0], ms.inputs[1]); L.new(b2.outputs[0], ms.inputs[2]); L.new(ms.outputs[0], n["World Output"].inputs[0])
if VIC:
    vc = [float(q) for q in (os.environ.get("CAMV") or "0,-9.6,2.15,94,22").split(",")]
    co.location = vc[:3]; co.rotation_euler = (math.radians(vc[3]), 0, 0); cd.lens = vc[4]; cd.shift_y = 0
S.render.engine = "CYCLES"; S.cycles.samples = SPP; S.cycles.use_denoising = True; S.cycles.max_bounces = 4; S.cycles.transparent_max_bounces = 8; S.cycles.sample_clamp_indirect = 3; S.cycles.device = "CPU"; S.render.threads_mode = "FIXED"; S.render.threads = max(1, (os.cpu_count() or 4) - 3)
S.view_settings.view_transform = "Standard"; S.render.resolution_x = W; S.render.resolution_y = round(W * SH / SW); S.render.filepath = os.path.join(OUT, f"blue-country-home{'' if TIME == 'noon' else '-' + TIME}.png" if HOME else "blue-country.png" if TIME == "noon" else f"blue-country-{TIME}.png"); S.render.image_settings.file_format = "PNG"
if VIC: S.render.resolution_y = round(W * 9 / 16); S.render.filepath = os.path.join(OUT, f"blue-victory-{TIME}.png")
S.use_nodes = True; t = S.node_tree; t.nodes.clear(); rl = t.nodes.new("CompositorNodeRLayers"); gl = t.nodes.new("CompositorNodeGlare"); gl.glare_type = "BLOOM"; cp = t.nodes.new("CompositorNodeComposite"); t.links.new(rl.outputs[0], gl.inputs[0]); t.links.new(gl.outputs[0], cp.inputs[0])
for k, q in (("Threshold", 1.0), ("Strength", .55), ("Size", .42)):
    if k in gl.inputs: gl.inputs[k].default_value = q
print("面", sum(len(o.data.polygons) for o in det), "幕", len(objs))
if SPP: bpy.ops.render.render(write_still=True); print("描けた")
if HOME or VIC or os.environ.get("NOBAKE"): sys.exit(0)
# ================= 頂点の色を焼いて、粗い立体を書き出す（絵の視点から写らない所に使う。色つき）=================
S.use_nodes = False
def split(o, cuts): bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True); bm.to_mesh(o.data); bm.free()
for o in det: o.hide_render = True
for o in objs: o.hide_render = False
for o in objs[:4]: split(o, 5)
S.cycles.samples = 16
for o in bpy.context.view_layer.objects: o.select_set(False)
for o in objs: o.data.color_attributes.new("c", "FLOAT_COLOR", "POINT"); o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.data.color_attributes.active_color_index = 0; bpy.ops.object.bake(type="COMBINED", target="VERTEX_COLORS")
srgb = lambda x: 12.92 * x if x <= .0031308 else 1.055 * min(x, 1) ** (1 / 2.4) - .055
c3 = [max(0, min(255, round(255 * srgb(q)))) for k in o.data.color_attributes[0].data for q in k.color[:3]]
bpy.context.view_layer.update(); o.data.calc_loop_triangles(); V = [round(q * 1000) for v in o.data.vertices for q in o.matrix_world @ v.co]; I = [k for q in o.data.loop_triangles for k in q.vertices]
json.dump({"unit": 1000, "cam": CAM, "pitch": PITCH, "persp": P, "axisY": AX, "stage": [SW, SH], "over": OVER, "v": V, "i": I, "c3": c3}, open(os.path.join(OUT, "blue-country.json" if TIME == "noon" else f"blue-country-{TIME}.json"), "w"), separators=(",", ":"))
print("頂点", len(V) // 3, "三角", len(I) // 3)
