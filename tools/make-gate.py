# ゲート侵攻で砕ける石の門の絵を描く（続き1177）。2枚とも同じ視点で、背景は透明。
#   gate.png … 門そのもの（灰色の石） / gate-rune.png … 彫り込みの線だけ（白。アプリが守る側の色を掛ける）
# 使い方: blender -b -P tools/make-gate.py -- 出力フォルダ [大きさ] [回数]
#   そのあと: ffmpeg -i gate.png -quality 86 assets/world/gate.webp（gate-rune も同じ）
import bpy, bmesh, sys, math, random
from mathutils import Vector
args = sys.argv[sys.argv.index("--") + 1:]
OUT, SIZE, SAMPLES = args[0], int(args[1]) if len(args) > 1 else 640, int(args[2]) if len(args) > 2 else 48
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def stone(name, base, bump=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]; b.inputs["Roughness"].default_value = 0.82
    c = n.new("ShaderNodeTexCoord"); big = n.new("ShaderNodeTexNoise"); fine = n.new("ShaderNodeTexNoise")
    big.inputs["Scale"].default_value = 2.2; big.inputs["Detail"].default_value = 8
    fine.inputs["Scale"].default_value = 17; fine.inputs["Detail"].default_value = 10; fine.inputs["Roughness"].default_value = 0.7
    for t in (big, fine): l.new(c.outputs["Object"], t.inputs["Vector"])
    r = n.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = 0.3; r.color_ramp.elements[1].position = 0.72
    r.color_ramp.elements[0].color = (base * 0.42, base * 0.43, base * 0.47, 1); r.color_ramp.elements[1].color = (base * 1.35, base * 1.35, base * 1.4, 1)
    mix = n.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"; mix.inputs[1].default_value = 0.55
    half = n.new("ShaderNodeMath"); half.operation = "MULTIPLY"; half.inputs[1].default_value = 0.45
    l.new(fine.outputs["Fac"], half.inputs[0]); l.new(big.outputs["Fac"], mix.inputs[0]); l.new(half.outputs[0], mix.inputs[2]); l.new(mix.outputs[0], r.inputs["Fac"])
    l.new(r.outputs["Color"], b.inputs["Base Color"])
    bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.05
    l.new(mix.outputs[0], bp.inputs["Height"]); l.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m
wall, door = stone("wall", 0.34), stone("door", 0.2, 0.7)
iron = bpy.data.materials.new("iron"); iron.use_nodes = True
p = iron.node_tree.nodes["Principled BSDF"]; p.inputs["Base Color"].default_value = (0.07, 0.075, 0.09, 1); p.inputs["Metallic"].default_value = 1; p.inputs["Roughness"].default_value = 0.42
rune = bpy.data.materials.new("rune"); rune.use_nodes = True
q = rune.node_tree.nodes["Principled BSDF"]; q.inputs["Base Color"].default_value = (0.01, 0.01, 0.012, 1); q.inputs["Roughness"].default_value = 1

def add(verts, mat, bevel=0.035, runes=False):  # 前の形(xz)を奥行き(y0..y1)へ押し出す
    pts, y0, y1 = verts
    me = bpy.data.meshes.new("m"); bm = bmesh.new()
    f = [bm.verts.new((x, y0, z)) for x, z in pts]; b = [bm.verts.new((x, y1, z)) for x, z in pts]
    n = len(pts); bm.faces.new(f); bm.faces.new(b[::-1])
    for i in range(n): bm.faces.new((f[i], b[i], b[(i + 1) % n], f[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("rune" if runes else "part", me); S.collection.objects.link(o); me.materials.append(mat)
    if bevel:
        k = o.modifiers.new("b", "BEVEL"); k.width = bevel; k.segments = 3
    return o
J = lambda a: random.uniform(-a, a)
def box(x0, x1, z0, z1, y0, y1, mat, **k): return add(([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1), mat, **k)

R, H = 0.92, 1.28      # 戸口の半径と、まっすぐな所の高さ
for s in (-1, 1):      # 柱: 不ぞろいの石を積む
    z = 0
    while z < 2.05:
        h = random.uniform(0.24, 0.36); w = 0.58 + J(0.05); xi = R + J(0.01)
        box(*sorted((s * xi, s * (xi + w))), z + 0.008, z + h - 0.008, -0.42 + J(0.03), 0.4, wall); z += h
    box(*sorted((s * (R - 0.05), s * (R + 0.72))), 0, 0.2, -0.56, 0.5, wall, bevel=0.05)
    box(*sorted((s * (R - 0.02), s * (R + 0.68))), z, z + 0.17, -0.52, 0.48, wall, bevel=0.05)
    top = z + 0.17
    for i in range(2): box(*sorted((s * (R + 0.02 + i * 0.36), s * (R + 0.28 + i * 0.36))), top, top + 0.3 + J(0.04), -0.44, 0.4, wall)
N = 11                 # 輪石
for i in range(N):
    a0, a1 = math.pi * i / N + 0.008, math.pi * (i + 1) / N - 0.008
    o = 1.4 + J(0.03) + (0.12 if i == N // 2 else 0)
    ring = [(math.cos(a0 + (a1 - a0) * k / 3) * R, H + math.sin(a0 + (a1 - a0) * k / 3) * R) for k in range(4)]
    out = [(math.cos(a1 - (a1 - a0) * k / 3) * o, H + math.sin(a1 - (a1 - a0) * k / 3) * o) for k in range(4)]
    add((ring + out, -0.5 + J(0.02) - (0.08 if i == N // 2 else 0), 0.4), wall)
for s in (-1, 1):      # 扉2枚（上は半円）
    pts = [(s * 0.012, 0.02)] + [(s * R * 0.995, 0.02)] + [(s * math.cos(t) * R * 0.995, H + math.sin(t) * R * 0.995) for t in [math.pi / 2 * k / 12 for k in range(12)]] + [(s * 0.012, H + R * 0.99)]
    add((pts if s > 0 else pts[::-1], -0.16, 0.05), door, bevel=0.02)
    for z in (0.34, 1.5):  # 鉄の帯と鋲
        box(*sorted((s * 0.05, s * 0.87)), z, z + 0.13, -0.215, -0.14, iron, bevel=0.012)
        for k in range(4):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.035, location=(s * (0.13 + k * 0.215), -0.215, z + 0.065)); bpy.context.object.data.materials.append(iron)
def groove(a, b, w=0.034):  # 彫り込みの線
    a, b = Vector(a), Vector(b); d = (b - a).normalized() * w * 0.5; n = Vector((-d.y, d.x))
    add(([tuple(a - d + n), tuple(a - d - n), tuple(b + d - n), tuple(b + d + n)], -0.172, -0.15), rune, bevel=0, runes=True)
c, r = Vector((0, 1.02)), 0.4   # 正六角形の立方体（このゲームのキューブ）
hexa = [c + Vector((math.cos(math.radians(90 + 60 * i)), math.sin(math.radians(90 + 60 * i)))) * r for i in range(6)]
for i in range(6): groove(hexa[i], hexa[(i + 1) % 6])
for i in (1, 3, 5): groove(c, hexa[i])
for s in (-1, 1):
    for z in (0.62, 1.42): groove((s * 0.52, z), (s * 0.78, z)); 
    groove((s * 0.78, 0.62), (s * 0.78, 1.42))
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); S.collection.objects.link(co); S.camera = co
pitch = math.radians(24); at = Vector((0, 0, 1.28)); cam.lens = 85
co.location = at + Vector((0, -math.cos(pitch), math.sin(pitch))) * 9.2; co.rotation_euler = (math.pi / 2 - pitch, 0, 0)
for loc, e, size, col in (((-4, -5, 6), 620, 2.2, (1, 0.98, 0.95)), ((5, -3, 2), 90, 4, (0.75, 0.82, 1)), ((2, 4, 5), 420, 2, (0.85, 0.9, 1))):
    L = bpy.data.lights.new("l", "AREA"); L.energy = e; L.size = size; L.color = col
    o = bpy.data.objects.new("l", L); o.location = loc; o.rotation_euler = (at - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
S.world = bpy.data.worlds.new("w"); S.world.use_nodes = True; S.world.node_tree.nodes["Background"].inputs[0].default_value = (0.12, 0.13, 0.16, 1)
S.render.engine = "CYCLES"; S.cycles.device = "CPU"; S.cycles.samples = SAMPLES; S.cycles.use_denoising = True
S.render.film_transparent = True; S.render.resolution_x = S.render.resolution_y = SIZE; S.view_settings.view_transform = "Standard"
S.render.image_settings.file_format = "PNG"; S.render.image_settings.color_mode = "RGBA"
S.render.filepath = OUT + "/gate.png"; bpy.ops.render.render(write_still=True)
# 彫り込みだけ: ほかは「くり抜き」にして、線を白く光らせる
hold = bpy.data.materials.new("h"); hold.use_nodes = True; t = hold.node_tree; t.nodes.clear()
t.links.new(t.nodes.new("ShaderNodeHoldout").outputs[0], t.nodes.new("ShaderNodeOutputMaterial").inputs[0])
q.inputs["Emission Color"].default_value = (1, 1, 1, 1); q.inputs["Emission Strength"].default_value = 1
for o in S.objects:
    if o.type == "MESH" and not o.name.startswith("rune"): o.data.materials[0] = hold
S.cycles.samples = 16; S.render.filepath = OUT + "/gate-rune.png"; bpy.ops.render.render(write_still=True)
