# 灰色の異世界（盤を置く場所）を作る。続き1157・1159
#   blender -b --factory-startup -P tools/make-gray-world.py -- <出力フォルダ> [幅] [サンプル数]
#   サンプル数を 0 にすると絵は描かず、立体（gray-world.json）だけを書き出す。
# 出すもの: gray-world.png（アプリの視点から描いた絵）と gray-world.json（その絵を映す粗い立体）。
#
# やり方＝「視点からの投影」。アプリの視点（盤を48度見下ろす）と同じ場所から高品質に描いた1枚を、
# 粗い立体に映写機のように映す。端末は光も影も霧もぼけも計算しないのに、視点が動くと
# 手前の柱と奥の地面がずれて見える（＝立体に見える）。
# 立体は2種類: objs＝書き出す粗い形（映写幕）／det＝絵にだけ写る細かい形（街並み・敷石・手すり・瓦礫）。
# 単位: 1.0 ＝ アプリの 100px（盤面の箱 .playmat-bg の幅 410px ＝ 4.1）。原点＝盤の中心、Z が上。
import bpy, bmesh, sys, math, random, json, os
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]; W = int(a[1]) if len(a) > 1 else 800; SPP = int(a[2]) if len(a) > 2 else 24
random.seed(7)
# ---- アプリの視点（1600x900・perspective 1090px・傾き42度・倍率1.2053 から計算した値）----
CAM = (0.0, -4.605, 8.346); PITCH = 42.0; P = 1090.0; AX = 134.39; SW, SH = 1600.0, 900.0
OVER = 1.35  # カメラが動いた時のために、画面より広めに描く
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
objs = []; det = []
GROUND = -17.0
TAU = 2 * math.pi
U = random.uniform
def mesh(name, verts, faces, to=None):
    m = bpy.data.meshes.new(name); m.from_pydata(verts, [], faces); m.update()
    o = bpy.data.objects.new(name, m); S.collection.objects.link(o); (objs if to is None else to).append(o); return o
QUADS = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
def boxv(cx, cy, z0, z1, sx, sy, rot=0.0, jag=0.0, top=1.0):
    v = []; c, s = math.cos(rot), math.sin(rot)
    for z, k in ((z0, 1.0), (z1, top)):
        for (x, y) in ((-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy)):
            x *= k; y *= k
            v.append((cx + x * c - y * s, cy + x * s + y * c, z + (U(-jag, jag) if z == z1 else 0)))
    return v
def box(*p, to=None, **k): return mesh("box", boxv(*p, **k), QUADS, to)
class Many:  # 細かい箱をまとめて1つの立体にする（数千個を別々の物にしない）
    def __init__(s): s.v = []; s.f = []
    def add(s, v, f): b = len(s.v); s.v += v; s.f += [tuple(b + i for i in q) for q in f]
    def box(s, *p, **k): s.add(boxv(*p, **k), QUADS)
    def done(s, name): return mesh(name, s.v, s.f, det)
def ring(cx, cy, z, r, n, jag=0.0, flute=0.0):
    return [(cx + (r - (flute if i % 2 else 0)) * math.cos(TAU * i / n), cy + (r - (flute if i % 2 else 0)) * math.sin(TAU * i / n), z + U(-jag, jag)) for i in range(n)]
def lathe(cx, cy, prof, n, jag=0.0, flute=0.0, to=None):  # 回転体。prof=[(半径,高さ)…] 最後の段だけ欠けさせる
    v = []; f = []
    for k, (r, z) in enumerate(prof): v += ring(cx, cy, z, r, n, jag if k == len(prof) - 1 else 0, flute)
    for k in range(len(prof) - 1):
        for i in range(n): a, b = k * n + i, k * n + (i + 1) % n; f.append((a, b, b + n, a + n))
    f.append(tuple(range((len(prof) - 1) * n, len(prof) * n)))
    return mesh("lathe", v, f, to)
from mathutils import noise as MN
def rock(cx, cy, z, r, sub, to, flat=.7, down=0.0, seed=None):  # seed: 粗い形と細かい形を同じ岩にする
    keep = random.getstate() if seed is not None else None
    if keep: random.seed(seed)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r); o0 = Vector((U(0, 99), U(0, 99), U(0, 99)))
    for q in bm.verts:
        p = q.co / r; d = 1 + .42 * MN.noise(p * 1.1 + o0) + (.3 * (.35 - abs(MN.noise(p * 2.4 + o0))) + .22 * (.3 - abs(MN.noise(p * 5.5 + o0))) + .05 * MN.noise(p * 15 + o0) if sub > 2 else 0)  # 稜線の立った割れ肌
        zz = q.co.z * flat; zz = min(zz, r * .32) if down else zz  # 浮島は上が平ら・下が尖る
        if down and zz < 0: zz *= down
        k = 1 - .55 * max(0, -zz / (r * max(down, 1) * flat)) if down else 1
        q.co = Vector((q.co.x * d * k, q.co.y * d * k, zz * d))
    m = bpy.data.meshes.new("rock"); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new("rock", m); o.location = (cx, cy, z); o.rotation_euler = (0, 0, U(0, 6)); S.collection.objects.link(o); to.append(o)
    if keep: random.setstate(keep)
    return o
# ---- はるか下の地面（映写幕）----
N = 26; R = 62.0; v = []; f = []
for j in range(N + 1):
    for i in range(N + 1):
        x = (i / N * 2 - 1) * R; y = (j / N * 2 - 1) * R + 14
        v.append((x, y, GROUND + (0 if math.hypot(x, y) < 30 else U(-.6, .6))))
for j in range(N):
    for i in range(N): k = j * (N + 1) + i; f.append((k, k + 1, k + N + 2, k + N + 1))
mesh("ground", v, f)
# ---- 盤を載せる塔の頂上 ----
top = box(0, 0, -.6, -.075, 3.35, 3.35); box(0, 0, -1.5, -.6, 3.7, 3.7); box(0, 0, -2.6, -1.5, 4.25, 4.25); box(0, 0, GROUND - 1, -2.6, 3.9, 3.9, top=1.0)
T = Many()  # 敷石: 大きさのばらばらな長い石を互い違いに積む（🔴 碁盤の目にするとカードのマスとまぎらわしい）
y = -3.34
while y < 3.3:
    g = min(U(.34, .78), 3.345 - y); g = g if 3.345 - y - g > .2 else 3.345 - y; x = -3.345
    while x < 3.3:
        ln_ = U(.55, 1.7); ln_ = ln_ if 3.345 - x - ln_ > .35 else 3.345 - x; mx_, my_ = x + ln_ / 2, y + g / 2
        e = max(abs(mx_) + ln_ / 2, abs(my_) + g / 2) > 3.3
        if not (e and random.random() < .1):
            if random.random() < .3:  # 割れて2つになった石
                k = ln_ * U(.35, .65); T.box(x + k / 2, my_, -.2, -.045 - U(0, .03), k / 2 - .009, g / 2 - .011, U(-.02, .02), .012); T.box(x + (k + ln_) / 2, my_, -.2, -.045 - U(0, .035), (ln_ - k) / 2 - .009, g / 2 - .011, U(-.02, .02), .012)
            else: T.box(mx_, my_, -.2, -.045 - U(0, .022), ln_ / 2 - .011, g / 2 - .011, U(-.012, .012) if e else 0, .008)
        x += ln_
    y += g
# 縁の段の飾り（くり形）と、側面の彫りの柱
for z, s, d in ((-.62, 3.52, .06), (-1.52, 3.86, .07), (-1.4, 3.8, .05), (-2.52, 4.36, .09), (-2.3, 4.3, .05)):
    for q in range(4):
        r = q * math.pi / 2; c, sn = math.cos(r), math.sin(r); k = 0
        while k < 12:
            w = s / 6; m = -s + w * (k + .5) * 1.0; k += 1
            if random.random() < .07: continue
            T.box(c * s - sn * m, sn * s + c * m, z - d, z + d, .1, w / 2 - .012, r, .008)
for q in range(4):
    r = q * math.pi / 2; c, sn = math.cos(r), math.sin(r)
    for k in range(-9, 10):
        m = k * .4; T.box(c * 4.27 - sn * m, sn * 4.27 + c * m, -2.24, -1.62, .05, .1, r)
        m = k * .36; T.box(c * 3.72 - sn * m, sn * 3.72 + c * m, -1.32, -.72, .04, .11, r)
    for k in range(-5, 6):
        m = k * .7; T.box(c * 3.95 - sn * m, sn * 3.95 + c * m, GROUND, -2.7, .16, .13, r)
# 台の段の上に散った欠片と砂利
for i in range(420):
    q = random.randrange(4); r = q * math.pi / 2; c, sn = math.cos(r), math.sin(r); lv = random.random()
    d, z = (U(2.35, 3.3), -.05) if lv < .55 else ((U(3.4, 3.68), -.6) if lv < .75 else (U(3.75, 4.2), -1.5))
    m = U(-d, d); a = U(.008, .03) * (2.2 if random.random() < .1 else 1); T.box(c * d - sn * m, sn * d + c * m, z - .02, z + a * U(.8, 1.8), a, a * U(.6, 1.2), U(0, 3), a * .4, top=.7)
T.done("top-detail")
# ---- 四方へ伸びる、途中で落ちた大橋 ----
B = Many()
for q, (n, gap) in enumerate(((11, {7, 9}), (9, {6}), (12, {5, 8, 10}), (9, {6}))):
    r = q * math.pi / 2; c, s = math.cos(r), math.sin(r)
    P2 = lambda d, o: (c * d - s * o, s * d + c * o)
    for k in range(n):
        d = 4.75 + k * 1.0; drop = 0 if k < 5 else (k - 4) * U(.05, .2); rr = r + (0 if k < 5 else U(-.1, .1))
        if k in gap: continue
        z = -2.5 - drop; box(*P2(d, 0), z - .42, z, .5, .92, rr)
        for i in range(2):
            for o in range(4):
                if k > 3 and random.random() < .16: continue
                x, y = P2(d - .25 + i * .5, -.66 + o * .44); B.box(x, y, z, z + U(.03, .055), .235, .205, rr, .006)
        for side in (-1, 1):  # 欄干
            if random.random() < .3 and k > 1: continue
            x, y = P2(d, side * .86); B.box(x, y, z + .3, z + .37, .49, .07, rr, .01)
            for i in range(5): x, y = P2(d - .4 + i * .2, side * .86); B.box(x, y, z, z + .3, .035, .045, rr)
        for i in range(3): x, y = P2(d, -.6 + i * .6); B.box(x, y, z - .62 - .25 * abs(math.sin(k * .8)), z - .4, .48, .1, rr)
    for k in (2, 6):  # 橋脚
        if k in gap: continue
        x, y = P2(4.75 + k, 0); lathe(x, y, [(.62, GROUND), (.5, -9), (.42, -3.6), (.6, -2.95)], 10)
B.done("bridge-detail")
# ---- 7本の大塔（都を囲む。どれも折れている）----
W2 = Many()
for i in range(7):
    t = TAU * (i + .5) / 7 + math.pi / 2; d = (10.2, 11.5, 9.6, 12, 12, 9.8, 11.4)[i]; x, y = math.cos(t) * d * 1.12, math.sin(t) * d
    h = (-3.4, -5.2, -4.2, -7.5, -7.8, -3.6, -4.8)[i]; H = h - GROUND; r = 1.25
    lathe(x, y, [(r * 1.7, GROUND), (r * 1.55, GROUND + H * .1), (r * 1.2, GROUND + H * .13), (r * 1.05, GROUND + H * .62), (r * 1.18, GROUND + H * .65), (r * .95, GROUND + H * .68), (r * .88, h - .9)], 22, .1)
    a0 = U(0, TAU)
    for k in range(30):  # 折れ口: 崩れ残った壁の輪
        a = TAU * k / 30; q = h - .5 + .75 * math.cos(a - a0) + U(-.28, .22); W2.box(x + math.cos(a) * r * .8, y + math.sin(a) * r * .8, h - 1.2, max(h - 1.0, q), .11, r * .092, a, .09)
    for k in range(4):  # 帯と縦の柱と、暗い窓
        z = GROUND + H * (.2 + k * .2); lathe(x, y, [(r * 1.16, z - .08), (r * 1.2, z), (r * 1.16, z + .1), (r * .9, z + .11)], 26, .03, 0, det)
    for k in range(13):
        a = TAU * k / 13; W2.box(x + math.cos(a) * r * 1.08, y + math.sin(a) * r * 1.08, GROUND + H * .13, h - U(.1, 2.2), .09, .1, a, .15)
    for k in range(26): a = U(0, TAU); q = U(r * .2, r * 2.9); rock(x + math.cos(a) * q, y + math.sin(a) * q, GROUND + .15, U(.12, .4), 2, det)
# ---- 滅びた都: 盤の塔を中心に、輪になった町並みと7本の大通り ----
CITY = Many()
def house(cx, cy, rot, w, d, h):  # 屋根の落ちた家: 壁4枚（窓で切れる）と、中の仕切り
    c, s = math.cos(rot), math.sin(rot); th = .05
    for (ox, oy, ln, ax) in ((0, -d, w, 0), (0, d, w, 0), (-w, 0, d, 1), (w, 0, d, 1)):
        n = max(2, int(ln / .17)); hh = h * U(.55, 1.05)
        for k in range(n):
            u = -ln + (k + .5) * 2 * ln / n; px, py = (ox + u, oy) if ax == 0 else (ox, oy + u); hh = max(.12, min(h * 1.1, hh + U(-.3, .24) * h))
            full = ln / n; a, b = (full, th) if ax == 0 else (th, full); X, Y = cx + px * c - py * s, cy + px * s + py * c
            if k % 2 and hh > h * .5:
                CITY.box(X, Y, GROUND - .3, GROUND + h * .22, a, b, rot); CITY.box(X, Y, GROUND + h * .5, GROUND + hh, a, b, rot, .05)
            else: CITY.box(X, Y, GROUND - .3, GROUND + hh, a, b, rot, .06)
    if random.random() < .5: CITY.box(cx, cy, GROUND - .3, GROUND + h * U(.2, .7), w * .95, th, rot, .12)
    if random.random() < .42: CITY.box(cx, cy, GROUND + h * .5, GROUND + h * .55, w * .96, d * U(.4, .95), rot, .08)
rr = 6.6
while rr < 44:
    n = int(TAU * rr / U(1.7, 2.1)); depth = U(.5, .85)
    for k in range(n):
        t = TAU * (k + U(-.08, .08)) / n; av = (t / TAU * 7) % 1.0
        if min(av, 1 - av) * TAU * rr / 7 < 1.15: continue  # 大通り
        if random.random() < .09: continue
        x, y = math.cos(t) * rr, math.sin(t) * rr
        if y < -13 or abs(x) > 34: continue
        tall = 2.6 if random.random() < .06 else 1
        house(x, y, t + math.pi / 2, U(.5, .82), depth * U(.7, 1), U(.6, 1.7) * tall)
    rr += depth * 2 + U(.55, .8) + (1.4 if random.random() < .22 else 0)
for i in range(7):  # 大通りの列柱と敷石
    t = TAU * i / 7
    for k in range(52):
        d = 6 + k * .62; x, y = math.cos(t) * d, math.sin(t) * d
        if y < -13: continue
        CITY.box(x, y, GROUND - .2, GROUND + .05, .29, .78, t, .02)
        for sd in (-1, 1):
            if random.random() < .3: continue
            h = U(.3, 1.5); ox, oy = x - math.sin(t) * sd * .95, y + math.cos(t) * sd * .95; CITY.box(ox, oy, GROUND, GROUND + h, .075, .075, t, .04); 
            if h > 1.2: CITY.box(ox, oy, GROUND + h, GROUND + h + .1, .13, .13, t, .02)
CITY.done("city")
RUB = Many()
for i in range(5200):
    t = U(0, TAU); d = U(5, 36); a = U(.03, .15); x, y = math.cos(t) * d, math.sin(t) * d
    if y > -13: RUB.box(x, y, GROUND - .1, GROUND + a * U(.5, 1.6), a, a * U(.6, 1.3), U(0, 3), a * .5, top=.65)
RUB.done("rubble")
# ---- 宙に止まったままの岩・橋のかけら ----
for (x, y, z, r) in ((-6.9, 3.1, -4.3, .95), (7.1, 2.4, -3.9, .8), (-8.6, -1.6, -5.4, 1.15), (8.9, -1.9, -5.8, 1.25), (-6.2, -3.7, -4.6, .55), (6.5, -3.9, -4.4, .6), (-10.8, 5.2, -6.4, 1.3), (11.2, 5.4, -6.8, 1.4), (4.6, 8.2, -5.2, .7), (-4.2, 8.6, -5.4, .8)):
    sd = int(x * 100); lo = rock(x, y, z, r, 2, objs, .55, 3.0, sd); rock(x, y, z, r, 6, det, .55, 3.0, sd)
    lo.hide_render = True  # 絵には細かい方だけ写す
    for k in range(9): a = U(0, TAU); q = r * U(1.0, 2.1); rock(x + math.cos(a) * q, y + math.sin(a) * q, z + U(-1.4, .5), r * U(.05, .2), 2, det)
    for k in range(3):
        if r > .75: a = U(0, TAU); q = r * U(.1, .5); lathe(x + math.cos(a) * q, y + math.sin(a) * q, [(.1, z), (.085, z + r * .28 + U(.1, .5))], 10, .05, .012, det)
# ---- 石の材質 ----
mat = bpy.data.materials.new("stone"); mat.use_nodes = True; nt = mat.node_tree; n = nt.nodes; L = nt.links; n.clear()
geo = n.new("ShaderNodeNewGeometry"); out = n.new("ShaderNodeOutputMaterial"); bs = n.new("ShaderNodeBsdfPrincipled")
POS = geo.outputs["Position"]
def noise(scale, det_, rough=.55): x = n.new("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = scale; x.inputs["Detail"].default_value = det_; x.inputs["Roughness"].default_value = rough; L.new(POS, x.inputs["Vector"]); return x.outputs[0]
def rng(src, a, b, c, d, smooth=False):
    m = n.new("ShaderNodeMapRange"); m.interpolation_type = "SMOOTHSTEP" if smooth else "LINEAR"
    for i, q in enumerate((a, b, c, d)): m.inputs[i + 1].default_value = q
    L.new(src, m.inputs[0]); return m.outputs[0]
def math2(op, p, q, r=None):
    m = n.new("ShaderNodeMath"); m.operation = op
    for i, k in enumerate((p, q, r)):
        if k is None: continue
        if isinstance(k, (int, float)): m.inputs[i].default_value = k
        else: L.new(k, m.inputs[i])
    return m.outputs[0]
# 角の摩耗: 丸めた法線と本当の法線の差＝角。そこを明るく削れた色にする
bev = n.new("ShaderNodeBevel"); bev.samples = 4; bev.inputs[0].default_value = .035
dot = n.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"; L.new(bev.outputs[0], dot.inputs[0]); L.new(geo.outputs["Normal"], dot.inputs[1])
edge = rng(dot.outputs["Value"], .995, .8, 0, 1)
big, mid, fine = noise(.45, 5), noise(3.2, 8, .62), noise(21, 6, .7)
stain = rng(noise(1.1, 7, .68), .42, .62, 0, 1, True)
v1 = math2("MULTIPLY", rng(big, .3, .7, .12, .30), rng(mid, .3, .7, .62, 1.3))
v2 = math2("MULTIPLY", v1, rng(fine, .3, .7, .78, 1.2))
v3 = math2("MULTIPLY", v2, rng(stain, 0, 1, .5, 1.08))
v4 = math2("ADD", v3, math2("MULTIPLY", math2("MULTIPLY", edge, rng(mid, .4, .6, .1, 1)), .2))
xyz = n.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Normal"], xyz.inputs[0])
v5 = math2("MULTIPLY", v4, rng(xyz.outputs[2], .2, .9, .72, 1.18))  # 上の面には灰が積もる
rgb = n.new("ShaderNodeCombineColor"); L.new(math2("MULTIPLY", v5, .97), rgb.inputs[0]); L.new(math2("MULTIPLY", v5, .985), rgb.inputs[1]); L.new(math2("MULTIPLY", v5, 1.03), rgb.inputs[2])
L.new(rgb.outputs[0], bs.inputs["Base Color"]); L.new(rng(stain, 0, 1, .42, .9), bs.inputs["Roughness"])  # しみは濡れて鈍く光る
vo = n.new("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = 2.3; L.new(POS, vo.inputs["Vector"])
crack = rng(math2("ADD", vo.outputs[0], rng(mid, .3, .7, .06, -.02)), 0, .03, 0, 1)
hgt = math2("ADD", math2("ADD", math2("MULTIPLY", mid, .8), math2("MULTIPLY", fine, .22)), math2("MULTIPLY", crack, .1))
bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .85; bp.inputs["Distance"].default_value = .09; L.new(hgt, bp.inputs["Height"]); L.new(bev.outputs[0], bp.inputs["Normal"]); L.new(bp.outputs[0], bs.inputs["Normal"])
# ---- 霧: 深いほど濃く、流れるむらがある ----
em = n.new("ShaderNodeEmission"); px = n.new("ShaderNodeSeparateXYZ"); L.new(POS, px.inputs[0])
deep = rng(px.outputs[2], -2.8, GROUND + 2.5, 0, .84, True)
ln = n.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(POS, ln.inputs[0]); far = rng(ln.outputs["Value"], 20, 50, 0, .95, True)
wisp = rng(noise(.13, 5, .6), .36, .66, .62, 1.3, True)
amt = math2("MINIMUM", math2("MULTIPLY", math2("MAXIMUM", deep, far), wisp), .97)
glow = rng(noise(.09, 3), .35, .7, .035, .15, True)
ec = n.new("ShaderNodeCombineColor"); L.new(math2("MULTIPLY", glow, .95), ec.inputs[0]); L.new(glow, ec.inputs[1]); L.new(math2("MULTIPLY", glow, 1.1), ec.inputs[2]); L.new(ec.outputs[0], em.inputs[0])
mix = n.new("ShaderNodeMixShader"); L.new(amt, mix.inputs[0]); L.new(bs.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs[0])
for o in objs + det: o.data.materials.append(mat)
# ---- 光: 左奥からの低い日ざし（長い影）＋右手前の弱い照り返し＋曇り空 ----
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.46, .5, .58, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .2
def sun_(e, ang, rx, ry):
    q = bpy.data.lights.new("sun", "SUN"); q.energy = e; q.angle = ang; o = bpy.data.objects.new("sun", q); o.rotation_euler = (math.radians(rx), math.radians(ry), 0); S.collection.objects.link(o)
sun_(8.6, .03, -40, -52); sun_(.4, .6, 38, 40)
# ---- カメラ ----
cd = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cd); S.collection.objects.link(co); S.camera = co
co.location = CAM; co.rotation_euler = (math.radians(PITCH), 0, 0); cd.sensor_width = 36; cd.lens = 36 * P / (SW * OVER); cd.shift_y = -(SH / 2 - AX) / (SW * OVER); cd.clip_end = 200
cd.dof.use_dof = True; cd.dof.focus_distance = 9.4; cd.dof.aperture_fstop = .32
S.render.engine = "CYCLES"; S.cycles.samples = SPP; S.cycles.use_denoising = True; S.cycles.max_bounces = 4
# GPU は最初の準備だけで数分かかって止まったように見えるので、CPU で描く（この大きさなら足りる）。
S.cycles.device = "CPU"
S.render.threads_mode = "FIXED"; S.render.threads = max(1, (os.cpu_count() or 4) - 3)  # 端末を固めない
S.view_settings.view_transform = "Standard"
S.render.resolution_x = W; S.render.resolution_y = round(W * SH / SW); S.render.filepath = os.path.join(OUT, "gray-world.png"); S.render.image_settings.file_format = "PNG"
if SPP: bpy.ops.render.render(write_still=True)
# ---- 頂点の色を焼く。絵の視点から写らない所（対戦開始の一周で見える手前側の地面や台の裏）に使う ----
# 🔴 形は変えない（平らなまま割るだけ）。上の絵と立体がずれると映写が合わなくなる。
def split(o, cuts):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True); bm.to_mesh(o.data); bm.free()
for o in det: o.hide_render = True
for o in objs: o.hide_render = False
split(objs[0], 1)
for o in objs[1:4]: split(o, 5)
S.cycles.samples = 24
for o in bpy.context.view_layer.objects: o.select_set(False)
for o in objs:
    o.data.color_attributes.new("c", "FLOAT_COLOR", "POINT"); o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join(); objs = [bpy.context.view_layer.objects.active]
objs[0].data.color_attributes.active_color_index = 0
bpy.ops.object.bake(type="COMBINED", target="VERTEX_COLORS")
srgb = lambda x: 12.92 * x if x <= .0031308 else 1.055 * min(x, 1) ** (1 / 2.4) - .055
C = [max(0, min(255, round(255 * srgb(sum(k.color[:3]) / 3)))) for k in objs[0].data.color_attributes[0].data]
print("頂点の色", min(C), sum(C) / len(C), max(C))
# ---- 粗い立体を書き出す（1/1000 単位の整数）----
bpy.context.view_layer.update(); V = []; I = []
for o in objs:
    b = len(V) // 3; o.data.calc_loop_triangles()
    for q in o.data.vertices: c = o.matrix_world @ q.co; V += [round(c.x * 1000), round(c.y * 1000), round(c.z * 1000)]
    for t in o.data.loop_triangles: I += [b + k for k in t.vertices]
json.dump({"unit": 1000, "cam": CAM, "pitch": PITCH, "persp": P, "axisY": AX, "stage": [SW, SH], "over": OVER, "v": V, "i": I, "c": C}, open(os.path.join(OUT, "gray-world.json"), "w"), separators=(",", ":"))
print("頂点", len(V) // 3, "三角", len(I) // 3)
