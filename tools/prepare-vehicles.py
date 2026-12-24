"""Turns the downloaded vehicle models into game-ready files in public/vehicles.
   blender -b --factory-startup -P tools/prepare-vehicles.py -- <folder with t10m.glb mtlb.glb ural.glb zis2.glb> [name]
Sources, all CC BY 4.0 (credits in public/vehicles/CREDITS.md), from huggingface.co/datasets/allenai/objaverse, glbs/:
   t10m 000-046/9aeda33a945c42f0bdebe3d1ef91da06   mtlb 000-144/369d8a7eb1ed4daeaa52843ba7563beb
   ural 000-143/f953c51a5dbc4a15949f4dcc0905c4e8   zis2 000-008/61e3cb4b62ad48b186596b0cd88fc156
Output: metres, wheels on the ground at 0, nose along -Z in three.js (+Y here). Nodes are named hull, turret, bed."""
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]; src = args[0]; only = args[1:]; out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'vehicles'); os.makedirs(out, exist_ok=True)
T = Matrix.Translation; RZ = lambda d: Matrix.Rotation(math.radians(d), 4, 'Z')

def load(name):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.join(src, name, name + '.glb'))
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in ms:  # bake every transform into the vertices
        o.data = o.data.copy(); m = o.matrix_world.copy(); o.parent = None; o.data.transform(m); o.matrix_world = Matrix()
        if m.determinant() < 0: o.data.flip_normals()
    for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']: bpy.data.objects.remove(o)
    return ms
def every(ms, m):
    for o in ms: o.data.transform(m)
def thin(o, target):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > target:
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004); bm.to_mesh(o.data); bm.free()
        if o.data.has_custom_normals: bpy.context.view_layer.objects.active = o; bpy.ops.mesh.customdata_custom_splitnormals_clear()
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = target / n; bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.modifier_apply(modifier='d')
        o.data.shade_smooth(); bpy.ops.object.shade_auto_smooth(angle=math.radians(38)) if False else o.data.set_sharp_from_angle(angle=math.radians(38)); o.select_set(False)
def join(ms, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; o.select_set(False); return o
def cut(o, test, name):
    """Move the faces that pass test into an object of their own."""
    n = o.copy(); n.data = o.data.copy(); bpy.context.scene.collection.objects.link(n); n.name = n.data.name = name
    for ob, keep in ((o, False), (n, True)):
        bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if test(f.calc_center_median()) != keep], context='FACES'); bm.to_mesh(ob.data); bm.free()
    return n
def save(name, big=2048, small=1024):
    for im in bpy.data.images:
        w, h = im.size; lim = big if max(w, h) >= 2048 else small
        if max(w, h) > lim: im.scale(int(w * lim / max(w, h)), int(h * lim / max(w, h)))
    p = os.path.join(out, name + '.glb'); bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', export_image_format='WEBP', export_image_quality=84, export_yup=True, export_animations=False, export_extras=False, export_copyright='CC BY 4.0, see CREDITS.md')
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            v = [o.matrix_world @ x.co for x in o.data.vertices]; print('OUT', name, o.name, sum(len(q.vertices) - 2 for q in o.data.polygons), [round(min(q[i] for q in v), 2) for i in range(3)], [round(max(q[i] for q in v), 2) for i in range(3)], len(o.data.materials), 'mats')
    print('SIZE', name, os.path.getsize(p) // 1000, 'kB')

def t10m():
    ms = load('t10m'); every(ms, RZ(90) @ T((0.08, -0.03, 0.02)))
    for o in ms:
        n = o.name; thin(o, 13000 if 'turret' in n else 9000 if 'body' in n else 2200 if 'torseoni' in n else 5000 if 'gusi' in n else 520)
    tu = [o for o in ms if 'turret' in o.name][0]; hull = join([o for o in ms if o is not tu], 'hull'); tu.name = tu.data.name = 'turret'
    ring = Vector((0.03, 0.62, 1.72)); tu.data.transform(T(-ring)); tu.location = ring
def mtlb():
    ms = load('mtlb'); s = 6.45 / 167.84; every(ms, RZ(180) @ Matrix.Scale(s, 4) @ T((-0.2, -0.9, 22.8)))
    for o in ms:
        if '#153' in o.name:  # the track texture does not survive re-encoding; plain worn steel reads the same
            for m in o.data.materials:
                n = m.node_tree.nodes; [n.remove(x) for x in list(n) if x.type == 'TEX_IMAGE']; b = [x for x in n if x.type == 'BSDF_PRINCIPLED'][0]; b.inputs['Base Color'].default_value = (.035, .031, .027, 1); b.inputs['Roughness'].default_value = .7; b.inputs['Metallic'].default_value = .5
    for o in ms: thin(o, 6500 if '#153' in o.name else 3200)
    join(ms, 'hull')
def ural():
    ms = load('ural'); every(ms, RZ(180) @ T((0, 0.47, 0)))
    o = join(ms, 'hull'); cut(o, lambda c: c.y < 0.17 and c.z > 1.18, 'bed')
def zis2():
    ms = load('zis2'); o = join(ms, 'hull'); v = [x.co.copy() for x in o.data.vertices]
    tip = min(v, key=lambda p: p.y); back = [p for p in v if 16 < (p - tip).length < 20]; mid = sum(back, Vector()) / len(back); d = mid - tip; yaw = math.degrees(math.atan2(d.x, d.y))
    o.data.transform(RZ(180 + yaw)); v = [x.co for x in o.data.vertices]; lo = min(p.z for p in v); nose = max(v, key=lambda p: p.y); s = 0.09
    # Centre on the axle, which sits under the shield, the tallest part
    top = max(v, key=lambda p: p.z); o.data.transform(Matrix.Scale(s, 4) @ T((-nose.x, -top.y, -lo))); thin(o, 26000); print('YAW', yaw)
for f in (t10m, mtlb, ural, zis2):
    if not only or f.__name__ in only: f(); save(f.__name__)
