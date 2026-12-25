# 灰色の異世界（盤を置く場所）を作る。続き1157
#   blender -b --factory-startup -P tools/make-gray-world.py -- <出力フォルダ> [幅] [サンプル数]
#   サンプル数を 0 にすると絵は描かず、立体（gray-world.json）だけを書き出す。
# 出すもの: gray-world.png（アプリの視点から描いた絵）と gray-world.json（その絵を映す粗い立体）。
#
# やり方＝「視点からの投影」。アプリの視点（盤を48度見下ろす）と同じ場所から高品質に描いた1枚を、
# 粗い立体に映写機のように映す。端末は光も影も霧もぼけも計算しないのに、視点が動くと
# 手前の柱と奥の地面がずれて見える（＝立体に見える）。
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
objs = []
GROUND = -6.5
def mesh(name, verts, faces):
    m = bpy.data.meshes.new(name); m.from_pydata(verts, [], faces); m.update()
    o = bpy.data.objects.new(name, m); S.collection.objects.link(o); objs.append(o); return o
def box(cx, cy, z0, z1, sx, sy, rot=0.0, tilt=0.0, jag=0.0):
    v = []
    for z in (z0, z1):
        for (x, y) in ((-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy)):
            zz = z + (random.uniform(-jag, jag) if z == z1 else 0)
            x2 = x + (tilt * (zz - z0)); c, s = math.cos(rot), math.sin(rot)
            v.append((cx + x2 * c - y * s, cy + x2 * s + y * c, zz))
    return mesh("box", v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
def column(cx, cy, z0, z1, r, n=12, jag=0.0, lean=(0, 0)):
    v = []; h = z1 - z0
    for k in (0, 1):
        for i in range(n):
            t = 2 * math.pi * i / n; z = z0 if k == 0 else z1 + random.uniform(-jag, jag) * r * 2
            rr = r * (1.08 if k == 0 else 0.92)
            v.append((cx + rr * math.cos(t) + lean[0] * h * k, cy + rr * math.sin(t) + lean[1] * h * k, z))
    f = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n, 2 * n))]
    return mesh("col", v, f)
def rock(cx, cy, z, r):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
    for q in bm.verts: q.co = Vector((q.co.x * random.uniform(.7, 1.3), q.co.y * random.uniform(.7, 1.3), q.co.z * random.uniform(.5, .9)))
    m = bpy.data.meshes.new("rock"); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new("rock", m); o.location = (cx, cy, z); o.rotation_euler = (0, 0, random.uniform(0, 6)); S.collection.objects.link(o); objs.append(o)
# 地面（ゆるくうねる）
N = 28; R = 34.0; v = []; f = []
for j in range(N + 1):
    for i in range(N + 1):
        x = (i / N * 2 - 1) * R; y = (j / N * 2 - 1) * R + 6
        v.append((x, y, GROUND + 0.5 * math.sin(x * .45 + 1) * math.cos(y * .38) + random.uniform(-.15, .15)))
for j in range(N):
    for i in range(N): k = j * (N + 1) + i; f.append((k, k + 1, k + N + 2, k + N + 1))
mesh("ground", v, f)
# 盤を載せる台（上から3段。いちばん上はマットよりひと回り大きい）
box(0, 0, -0.55, -0.04, 3.35, 3.35); box(0, 0, -1.3, -0.55, 3.85, 3.85); box(0, 0, GROUND - .5, -1.3, 4.35, 4.35)
# 四方から台へ伸びる、途中で崩れた橋（4人の席の方向）
for q in range(4):
    r = q * math.pi / 2
    for k in range(9):
        d = 4.6 + k * 1.02
        if random.random() < (0.0 if k < 2 else 0.24): continue
        c, s = math.cos(r), math.sin(r); off = random.uniform(-.06, .06)
        box(c * d - s * off, s * d + c * off, -1.95 - k * .13, -1.45 - k * .13 + random.uniform(-.06, .06), .49, .95 + random.uniform(-.12, .05), r + random.uniform(-.03, .03))
        if k % 3 == 1:
            box(c * d, s * d, GROUND - .5, -1.95 - k * .13, .35, .7, r)
# 7本の大柱（輪に並ぶ。どれも途中で折れている）
for i in range(7):
    t = 2 * math.pi * (i + .5) / 7 + math.pi / 2; d = 7.4
    x, y = math.cos(t) * d * 1.18, math.sin(t) * d
    h = random.uniform(-2.6, .6)
    box(x, y, GROUND - .3, GROUND + .8, 1.0, 1.0, t); column(x, y, GROUND + .8, h, .62, 14, .55)
# 崩れた列柱・壁・瓦礫
for i in range(46):
    t = random.uniform(0, 2 * math.pi); d = random.uniform(8.5, 24); x, y = math.cos(t) * d * 1.2, math.sin(t) * d + 3
    if abs(x) < 1.6 or abs(y) < 1.6: continue
    column(x, y, GROUND - .3, GROUND + random.choice([.6, 1.4, 2.6, 4.2]) * random.uniform(.8, 1.2), random.uniform(.28, .5), 9, .6, (random.uniform(-.05, .05), random.uniform(-.05, .05)))
for i in range(34):
    t = random.uniform(0, 2 * math.pi); d = random.uniform(8, 25); x, y = math.cos(t) * d * 1.2, math.sin(t) * d + 3
    if abs(x) < 2 or abs(y) < 2: continue
    box(x, y, GROUND - .4, GROUND + random.uniform(.8, 3.6), random.uniform(1.0, 2.6), random.uniform(.25, .4), random.choice([0, math.pi / 2]) + random.uniform(-.15, .15), 0, .55)
for i in range(120):
    t = random.uniform(0, 2 * math.pi); d = random.uniform(5.2, 20); rock(math.cos(t) * d * 1.2, math.sin(t) * d + 2, GROUND + random.uniform(0, .25), random.uniform(.12, .55))
# 宙に浮いたままの岩と床のかけら（時が止まった異世界）
for i in range(26):
    t = random.uniform(0, 2 * math.pi); d = random.uniform(5.6, 11); x, y = math.cos(t) * d * 1.15, math.sin(t) * d
    if abs(x) < 4.6 and y < 5: continue
    rock(x, y, random.uniform(-4.6, -1.2), random.uniform(.18, .8))
# ---- 石の材質＋高さと距離の霧 ----
mat = bpy.data.materials.new("stone"); mat.use_nodes = True; nt = mat.node_tree; n = nt.nodes; L = nt.links; n.clear()
geo = n.new("ShaderNodeNewGeometry"); out = n.new("ShaderNodeOutputMaterial"); bs = n.new("ShaderNodeBsdfPrincipled"); bs.inputs["Roughness"].default_value = .92
def noise(scale, det): x = n.new("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = scale; x.inputs["Detail"].default_value = det; L.new(geo.outputs["Position"], x.inputs["Vector"]); return x
n1, n2 = noise(.7, 6), noise(5.5, 9)
vo = n.new("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = .8; wp = noise(1.2, 1.5); wv = n.new("ShaderNodeVectorMath"); wv.operation = "MULTIPLY_ADD"; wv.inputs[1].default_value = (.55, .55, .55); L.new(wp.outputs["Color"], wv.inputs[0]); L.new(geo.outputs["Position"], wv.inputs[2]); L.new(wv.outputs[0], vo.inputs["Vector"])
cr = n.new("ShaderNodeMapRange"); cr.inputs[1].default_value = 0; cr.inputs[2].default_value = .022; cr.inputs[3].default_value = .45; cr.inputs[4].default_value = 1; L.new(vo.outputs[0], cr.inputs[0])
ramp = n.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].position = .3; ramp.color_ramp.elements[0].color = (.055, .056, .06, 1); ramp.color_ramp.elements[1].position = .72; ramp.color_ramp.elements[1].color = (.40, .40, .41, 1); L.new(n1.outputs[0], ramp.inputs[0])
def mul(p, q):
    m = n.new("ShaderNodeMix"); m.data_type = "RGBA"; m.blend_type = "MULTIPLY"; m.inputs[0].default_value = 1; L.new(p, m.inputs[6]); L.new(q, m.inputs[7]); return m.outputs[2]
sp = n.new("ShaderNodeMapRange"); sp.inputs[1].default_value = .3; sp.inputs[2].default_value = .7; sp.inputs[3].default_value = .6; sp.inputs[4].default_value = 1.15; L.new(n2.outputs[0], sp.inputs[0])
L.new(mul(mul(ramp.outputs[0], sp.outputs[0]), cr.outputs[0]), bs.inputs["Base Color"])
add = n.new("ShaderNodeMath"); add.operation = "MULTIPLY_ADD"; add.inputs[1].default_value = .5; L.new(n2.outputs[0], add.inputs[0]); L.new(cr.outputs[0], add.inputs[2])
bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .7; bp.inputs["Distance"].default_value = .12; L.new(add.outputs[0], bp.inputs["Height"]); L.new(bp.outputs[0], bs.inputs["Normal"])
em = n.new("ShaderNodeEmission"); em.inputs[0].default_value = (.085, .088, .096, 1)
xyz = n.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Position"], xyz.inputs[0])
hz = n.new("ShaderNodeMapRange"); hz.interpolation_type = "SMOOTHSTEP"; hz.inputs[1].default_value = -1.2; hz.inputs[2].default_value = GROUND - .3; hz.inputs[3].default_value = 0; hz.inputs[4].default_value = .62; L.new(xyz.outputs[2], hz.inputs[0])
ln = n.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(geo.outputs["Position"], ln.inputs[0])
fr = n.new("ShaderNodeMapRange"); fr.inputs[1].default_value = 9; fr.inputs[2].default_value = 27; fr.inputs[3].default_value = 0; fr.inputs[4].default_value = .8; L.new(ln.outputs["Value"], fr.inputs[0])
wisp = noise(.22, 4); wm = n.new("ShaderNodeMapRange"); wm.inputs[1].default_value = .35; wm.inputs[2].default_value = .7; wm.inputs[3].default_value = .55; wm.inputs[4].default_value = 1.35; L.new(wisp.outputs[0], wm.inputs[0])
mx = n.new("ShaderNodeMath"); mx.operation = "MAXIMUM"; L.new(hz.outputs[0], mx.inputs[0]); L.new(fr.outputs[0], mx.inputs[1])
fm = n.new("ShaderNodeMath"); fm.operation = "MULTIPLY"; fm.use_clamp = True; L.new(mx.outputs[0], fm.inputs[0]); L.new(wm.outputs[0], fm.inputs[1])
ms = n.new("ShaderNodeMixShader"); L.new(fm.outputs[0], ms.inputs[0]); L.new(bs.outputs[0], ms.inputs[1]); L.new(em.outputs[0], ms.inputs[2]); L.new(ms.outputs[0], out.inputs[0])
for o in objs: o.data.materials.append(mat)
# ---- 光（左上から弱い日ざし＋曇り空）----
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.5, .52, .56, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .3
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 4.4; sun.angle = .12; so = bpy.data.objects.new("sun", sun); so.rotation_euler = (math.radians(-38), math.radians(-34), 0); S.collection.objects.link(so)
# ---- カメラ ----
cd = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cd); S.collection.objects.link(co); S.camera = co
co.location = CAM; co.rotation_euler = (math.radians(PITCH), 0, 0); cd.sensor_width = 36; cd.lens = 36 * P / (SW * OVER); cd.shift_y = -(SH / 2 - AX) / (SW * OVER); cd.clip_end = 200
cd.dof.use_dof = True; cd.dof.focus_distance = 9.4; cd.dof.aperture_fstop = .09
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
