# 段位の宝石（光が巡る立方体）のコマを描く道具（続き1161）
# ------------------------------------------------------------------------------------
# 使い方: blender -b --factory-startup -P tools/make-rank-gem.py -- <body|shine|metal> <出力フォルダ> [1辺px] [コマ数]
#
# 原画（assets/rank-gauge/gem-*.webp と、段位バッジ中央の立方体）と同じ向き＝立方体を角から見下ろす形で、
# **外の輪郭がちょうど正六角形になる向きで止めておく**（ユーザー指定。ゲージの枠も正六角形）。
# 動かすのは**まわりの光と景色だけ**。どちらも120度で同じ並びに戻るように置いてあるので、120度ぶんで輪になる。
# **色は付けない**（白い宝石1組だけ）。端末が body に色を掛け、shine を足す（src/rank-3d.js）ので、
# 7色ぶんの絵を持たずに済む。
#   body  … 透き通った石の中身（色を掛ける）
#   shine … 表面の照り返しだけ（黒地。足し算で重ねる）
#   metal … 磨いた金属（ブロンズ〜プラチナの中央の立方体。色を掛ける）
import bpy, sys, math, os

args = sys.argv[sys.argv.index("--") + 1:]
kind, out = args[0], args[1]
size = int(args[2]) if len(args) > 2 else 128
frames = int(args[3]) if len(args) > 3 else 24
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 14
sc.cycles.transmission_bounces = 12
sc.cycles.caustics_refractive = False
sc.render.resolution_x = sc.render.resolution_y = size
sc.render.film_transparent = True
sc.cycles.film_transparent_glass = False
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.threads_mode = "FIXED"
sc.render.threads = max(2, (os.cpu_count() or 4) - 2)

# まわりの景色: 上が明るく下が暗い空に、明暗の帯。屈折すると面ごとに違う明るさになる
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
nt = w.node_tree
bg = nt.nodes["Background"]
if kind == "shine":
    bg.inputs[0].default_value = (0, 0, 0, 1)
else:
    geo = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Generated"], sep.inputs[0])

    def calc(op, x, y):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        for slot, v in ((0, x), (1, y)):
            if isinstance(v, (int, float)):
                n.inputs[slot].default_value = v
            else:
                nt.links.new(v, n.inputs[slot])
        return n

    # 方角の3倍で波打つ景色（＝120度で同じ並びに戻る）。高さでもずらして、斜めの帯にする
    side = calc("ARCTAN2", sep.outputs[1], sep.outputs[0])
    turned = calc("SUBTRACT", side.outputs[0], 0.0)  # 2つ目の値を、コマごとに進める
    bands = calc("ADD", calc("MULTIPLY", turned.outputs[0], 3.0).outputs[0], calc("MULTIPLY", sep.outputs[2], 5.0).outputs[0])
    wave = calc("ADD", calc("MULTIPLY", calc("SINE", bands.outputs[0], 0.0).outputs[0], 0.5).outputs[0], 0.5)
    up = nt.nodes.new("ShaderNodeMapRange")
    up.inputs[1].default_value, up.inputs[2].default_value = -1, 1
    up.inputs[3].default_value, up.inputs[4].default_value = (-0.12, 0.62) if kind == "body" else (-0.2, 0.5)
    nt.links.new(sep.outputs[2], up.inputs[0])
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY_ADD"
    mul.inputs[1].default_value = 0.5
    nt.links.new(wave.outputs[0], mul.inputs[0])
    nt.links.new(up.outputs[0], mul.inputs[2])
    nt.links.new(mul.outputs[0], bg.inputs[0])


def material(name, **kw):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items():
        p.inputs[k.replace("_", " ")].default_value = v
    return m


def cube(edge, bevel, mat, seg=2):
    bpy.ops.mesh.primitive_cube_add(size=edge)
    o = bpy.context.object
    b = o.modifiers.new("b", "BEVEL")
    b.width, b.segments = bevel, seg
    o.data.materials.append(mat)
    return o


pivot = bpy.data.objects.new("pivot", None)
sc.collection.objects.link(pivot)
pivot.rotation_euler = (0, 0, math.radians(45))  # 角が真正面＝輪郭が正六角形
parts = []
if kind == "body":
    parts.append(cube(1, 0.05, material("glass", Base_Color=(1, 1, 1, 1), Roughness=0.02, IOR=1.5, Transmission_Weight=1.0), 1))
    # 原画の「石の中にもう1つの立方体」。中の面で光がもう一度折れる
    core = cube(0.5, 0.05, material("core", Base_Color=(0.75, 0.75, 0.75, 1), Roughness=0.06, IOR=1.9, Transmission_Weight=1.0), 1)
    parts.append(core)
elif kind == "shine":
    m = material("skin", Base_Color=(0, 0, 0, 1), Roughness=0.08, IOR=2.2)
    t = m.node_tree
    # 磨いた石のわずかなうねり。真っ平らだと、面が丸ごと光るか真っ黒かのどちらかになる
    coord, noise, bump = (t.nodes.new(n) for n in ("ShaderNodeTexCoord", "ShaderNodeTexNoise", "ShaderNodeBump"))
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 1.6, 0
    bump.inputs["Strength"].default_value = 0.55
    t.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    t.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    t.links.new(bump.outputs[0], t.nodes["Principled BSDF"].inputs["Normal"])
    parts.append(cube(1, 0.05, m, 1))
else:
    m = material("metal", Base_Color=(0.86, 0.86, 0.86, 1), Roughness=0.3, Metallic=1.0)
    t = m.node_tree
    # 長く使われた金属: 細かなへこみと、くもり
    coord, noise, bump = (t.nodes.new(n) for n in ("ShaderNodeTexCoord", "ShaderNodeTexNoise", "ShaderNodeBump"))
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 7, 6
    bump.inputs["Strength"].default_value = 0.22
    rough = t.nodes.new("ShaderNodeMapRange")
    rough.inputs[3].default_value, rough.inputs[4].default_value = 0.16, 0.5
    t.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    t.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    t.links.new(noise.outputs["Fac"], rough.inputs[0])
    t.links.new(bump.outputs[0], t.nodes["Principled BSDF"].inputs["Normal"])
    t.links.new(rough.outputs[0], t.nodes["Principled BSDF"].inputs["Roughness"])
    parts.append(cube(1, 0.045, m, 3))
for p in parts:
    p.parent = pivot


lamps = bpy.data.objects.new("lamps", None)
sc.collection.objects.link(lamps)


def area(loc, energy, sx, sy, color=(1, 1, 1)):
    l = bpy.data.lights.new("a", "AREA")
    l.shape, l.size, l.size_y, l.energy, l.color = "RECTANGLE", sx, sy, energy, color
    for k in range(3):  # 同じ光を120度ずつ回して3つ
        a = math.radians(120 * k)
        o = bpy.data.objects.new("a", l)
        o.location = (loc[0] * math.cos(a) - loc[1] * math.sin(a), loc[0] * math.sin(a) + loc[1] * math.cos(a), loc[2])
        o.rotation_euler = (-o.location).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(o)
        o.parent = lamps


if kind == "shine":
    # 見下ろしているので、上の面が映すのは「奥の空」、手前の2面が映すのは「斜め下」。
    # そこへ細長い光を置くと、光が巡って来た面に、すっと照り返しが走る
    area((0.9, 4.0, 2.9), 60, 0.6, 2.4)
    area((-3.9, -1.7, -3.0), 70, 0.8, 2.6, (1, 0.94, 0.86))
    area((-1.0, -4.1, -3.0), 40, 0.35, 2.6, (0.86, 0.93, 1))
elif kind == "metal":
    area((-0.6, 4.0, 2.9), 26, 1.4, 2.2)
    area((-3.9, -1.7, -3.0), 32, 1.4, 2.6, (1, 0.96, 0.9))

cam = bpy.data.cameras.new("c")
cam.type = "ORTHO"
cam.ortho_scale = 1.633 / 0.86  # 原画と同じ大きさに写る
co = bpy.data.objects.new("c", cam)
e = math.atan(1 / math.sqrt(2))  # 角から見下ろす角度（原画の向き）
co.location = (0, -6 * math.cos(e), 6 * math.sin(e))
co.rotation_euler = (math.pi / 2 - e, 0, 0)
sc.collection.objects.link(co)
sc.camera = co

for i in range(frames):
    if len(args) > 4 and i not in [int(x) for x in args[4].split(",")]:
        continue
    turn = math.radians(120 * i / frames)
    lamps.rotation_euler = (0, 0, turn)
    if kind != "shine":
        turned.inputs[1].default_value = turn
    sc.render.filepath = os.path.join(out, f"{kind}-{i:02d}.png")
    bpy.ops.render.render(write_still=True)
print("DONE", kind)
