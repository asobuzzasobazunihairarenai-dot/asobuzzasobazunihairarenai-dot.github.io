# 黒のキューブ（ノワール）の絵を1枚描く（#1084）。紋様は駒の絵 assets/pieces/noir.webp をそのまま彫る。
#   blender -b -P tools/make-noir-cube.py -- 出力.png [大きさ] [回数]
# 外の輪郭が正六角形に見える向き（真ん中の角がこちらを向く）で、溝の白い線が光る。
import bpy, sys, os, math
from mathutils import Vector
out, *r = sys.argv[sys.argv.index("--") + 1:]
size = int(r[0]) if r else 512
spp = int(r[1]) if len(r) > 1 else 96
tex = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "pieces", "noir.webp")
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = spp; sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = size
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "Standard"
sc.world = bpy.data.worlds.new("w"); sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.06, 0.09, 1)
bpy.ops.mesh.primitive_cube_add(size=2)
o = bpy.context.object
m = bpy.data.materials.new("noir"); m.use_nodes = True
n, l = m.node_tree.nodes, m.node_tree.links
b = n["Principled BSDF"]
im = n.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(tex); im.image.colorspace_settings.name = "sRGB"
uv = n.new("ShaderNodeTexCoord"); l.new(uv.outputs["UV"], im.inputs[0])
bw = n.new("ShaderNodeRGBToBW"); l.new(im.outputs[0], bw.inputs[0])
ramp = n.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[1].position = 0.6
l.new(bw.outputs[0], ramp.inputs[0])
mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"
mix.inputs[6].default_value = (0.006, 0.006, 0.009, 1); mix.inputs[7].default_value = (0.75, 0.78, 0.85, 1)
l.new(ramp.outputs[0], mix.inputs[0]); l.new(mix.outputs[2], b.inputs["Base Color"])
b.inputs["Roughness"].default_value = 0.16; b.inputs["Metallic"].default_value = 0.35
b.inputs["Coat Weight"].default_value = 0.8; b.inputs["Coat Roughness"].default_value = 0.06
b.inputs["Emission Color"].default_value = (0.72, 0.82, 1, 1)
g = n.new("ShaderNodeMath"); g.operation = "MULTIPLY"; g.inputs[1].default_value = 0.55
l.new(ramp.outputs[0], g.inputs[0]); l.new(g.outputs[0], b.inputs["Emission Strength"])
bump = n.new("ShaderNodeBump"); bump.invert = True; bump.inputs["Distance"].default_value = 0.06
l.new(ramp.outputs[0], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
o.data.materials.append(m)
# 1面に1枚ずつ（面のUVを0〜1に）
u = o.data.uv_layers.active.data
for f in o.data.polygons:
    for i, c in zip(f.loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
        u[i].uv = c
bv = o.modifiers.new("b", "BEVEL"); bv.width = 0.05; bv.segments = 4; bv.loop_slide = True
for f in o.data.polygons: f.use_smooth = True
def area(loc, e, s, col):
    d = bpy.data.lights.new("a", "AREA"); d.energy = e; d.size = s; d.color = col
    q = bpy.data.objects.new("a", d); sc.collection.objects.link(q); q.location = loc
    q.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
area((-1, 5, 6), 520, 4, (0.85, 0.92, 1)); area((7, -1, -1.5), 300, 3, (0.55, 0.7, 1)); area((-1, -7, -1), 220, 3, (1, 0.9, 0.78))
cd = bpy.data.cameras.new("c"); cd.type = "ORTHO"; cd.ortho_scale = 3.5
cam = bpy.data.objects.new("c", cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (6, -6, 6); cam.rotation_euler = (-Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
sc.render.filepath = os.path.abspath(out); bpy.ops.render.render(write_still=True)
