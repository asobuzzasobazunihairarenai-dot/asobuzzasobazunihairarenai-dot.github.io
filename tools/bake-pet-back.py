# 立体ペットの「後ろ姿が無地」を、平面ペット用の後ろ姿の絵で焼き直す（2026-12-21・続き1150）。
#
#   "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" --background \
#     --python tools/bake-pet-back.py -- --pet cubit --art <後ろ姿のPNG> --out <焼いたPNG> [--soft 0.45]
#
# 【なぜ要るか】立体データは Meshy が**正面1枚の絵から**作ったので、背中が
#   ほぼ無地のクリーム色だった。平面ペット用の後ろ姿の絵（cubit-back-*.webp）は
#   前からあるので、それを後ろから投影して、いまの絵の「後ろ向きの面」だけを塗り替える。
#
# 🔴 **glb は Blender から書き出さない。** 書き出すと形の変化（シェイプキー）の名前が
#   増えて立体ペットが丸ごと読めなくなった実害がある（続き1116）。このツールは
#   **焼いた絵（PNG）を出すだけ**で、glb への差し替えは tools/patch-glb-texture.mjs が
#   「絵のかたまりだけ」を入れ替える形で行う。
#
# ⚠ 絵は webp のままでは Blender が読めない。先に ffmpeg で PNG にしておく。
# ⚠ --soft は「どれだけ後ろを向いた面から塗るか」。小さいと横からも塗られて色が滲み、
#   大きいと背中の端が無地のまま残る。0.45 で実際に絵を見て決めた。
import bpy, sys, numpy as np

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(name, dflt=None):
    return argv[argv.index(name) + 1] if name in argv else dflt
GLB  = opt("--glb")
ART  = opt("--art")
OUT  = opt("--out")
SOFT = float(opt("--soft", "0.45"))
FIT  = float(opt("--fit", "1.0"))
assert GLB and ART and OUT, "--glb / --art / --out が要る"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
ob = [o for o in bpy.data.objects if o.type == "MESH"][0]
me = ob.data
bpy.context.view_layer.objects.active = ob

# ① 後ろ姿の絵の「中身がある範囲」を測る
art = bpy.data.images.load(ART)
aw, ah = art.size
alpha = np.array(art.pixels[:]).reshape(ah, aw, 4)[:, :, 3]
ys, xs = np.nonzero(alpha > 0.35)
ax0, ax1, ay0, ay1 = xs.min() / aw, xs.max() / aw, ys.min() / ah, ys.max() / ah

# ② 立体を後ろ（glTF を読むと +Y が後ろ・+Z が上）から見た時の幅と高さ
co = np.array([v.co[:] for v in me.vertices])
mx0, mx1, mz0, mz1 = co[:, 0].min(), co[:, 0].max(), co[:, 2].min(), co[:, 2].max()
s = ((ay1 - ay0) / (mz1 - mz0)) * FIT
cu, cv = (ax0 + ax1) / 2, (ay0 + ay1) / 2
mcx, mcz = (mx0 + mx1) / 2, (mz0 + mz1) / 2
uv = me.uv_layers.new(name="proj")
for loop in me.loops:                      # 後ろから見るので x は鏡
    v = me.vertices[loop.vertex_index].co
    uv.data[loop.index].uv = (cu - (v[0] - mcx) * s, cv + (v[2] - mcz) * s)

# ③ 「後ろ向きの面だけ投影した絵、それ以外はいまの絵」を1枚に焼く
mat = me.materials[0]
nt = mat.node_tree; nodes, links = nt.nodes, nt.links
old_img = [n for n in nodes if n.type == "TEX_IMAGE"][0].image
for n in list(nodes):
    nodes.remove(n)
out, emit, mix = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeMixRGB")
texA = nodes.new("ShaderNodeTexImage"); texA.image = old_img
uvA  = nodes.new("ShaderNodeUVMap");    uvA.uv_map = "UVMap"
texB = nodes.new("ShaderNodeTexImage"); texB.image = art; texB.extension = "CLIP"
uvB  = nodes.new("ShaderNodeUVMap");    uvB.uv_map = "proj"
geo, sep = nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeSeparateXYZ")
rng = nodes.new("ShaderNodeMapRange"); rng.inputs[1].default_value = SOFT
rng.inputs[2].default_value = SOFT + 0.35; rng.clamp = True
mul = nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"
links.new(geo.outputs["Normal"], sep.inputs[0]); links.new(sep.outputs["Y"], rng.inputs[0])
links.new(rng.outputs[0], mul.inputs[0]); links.new(texB.outputs["Alpha"], mul.inputs[1])
links.new(uvA.outputs[0], texA.inputs[0]); links.new(uvB.outputs[0], texB.inputs[0])
links.new(texA.outputs["Color"], mix.inputs[1]); links.new(texB.outputs["Color"], mix.inputs[2])
links.new(mul.outputs[0], mix.inputs[0])
links.new(mix.outputs[0], emit.inputs[0]); links.new(emit.outputs[0], out.inputs[0])

baked = bpy.data.images.new("baked", old_img.size[0], old_img.size[1], alpha=False)
tgt = nodes.new("ShaderNodeTexImage"); tgt.image = baked
nodes.active = tgt
me.uv_layers.active = me.uv_layers["UVMap"]
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 1
sc.render.bake.margin = 8; sc.render.bake.use_clear = True
bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True)
bpy.ops.object.bake(type="EMIT")
baked.filepath_raw = OUT; baked.file_format = "PNG"; baked.save()
print("BAKED " + OUT)
