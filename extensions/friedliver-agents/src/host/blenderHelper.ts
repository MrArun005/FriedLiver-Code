// The one script Blender runs for browser_blender (blender.ts). It reads scene.json (checked by shared/scene.ts) from the
// folder it is given, and writes picture.png and scene.blend there. Blender 4.2 and newer.
export const BLENDER_PY = String.raw`
import bpy, json, math, os, sys
from mathutils import Matrix, Vector

folder, engine = sys.argv[-2:]
with open(os.path.join(folder, 'scene.json'), encoding='utf-8') as f:
    S = json.load(f)
scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)


def colour(h):
    h = h.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v) + (1,)


def put(node, names, value):
    for n in names:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return


def material(t):
    m = bpy.data.materials.new(t.get('name', t['shape']))
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    c = colour(t.get('colour', '#c8c8c8'))
    put(b, ['Base Color'], c)
    put(b, ['Metallic'], t.get('metal', 0))
    put(b, ['Roughness'], t.get('rough', 0.05 if t.get('glass') else 0.45))
    put(b, ['Transmission Weight', 'Transmission'], t.get('glass', 0))
    if t.get('glass') and hasattr(m, 'use_raytrace_refraction'):
        m.use_raytrace_refraction = True
    if t.get('glow'):
        put(b, ['Emission Color', 'Emission'], c)
        put(b, ['Emission Strength'], t['glow'])
    m.diffuse_color = c
    return m


def lathe(t):
    n, p = 96, t['profile']
    verts = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for r, z in p for k in range(n)]
    faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(p) - 1) for k in range(n)]
    return mesh(verts, faces)


def mesh(verts, faces):
    me = bpy.data.meshes.new('mesh')
    me.from_pydata(verts, [], faces)
    me.validate()
    # Corners at the same place (a lathe's tip) made one, and every face turned outwards.
    import bmesh
    b = bmesh.new()
    b.from_mesh(me)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(me)
    b.free()
    o = bpy.data.objects.new('thing', me)
    scene.collection.objects.link(o)
    return o


def tube(t):
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = t.get('thick', 0.05)
    cu.bevel_resolution = 6
    cu.resolution_u = 16
    cu.use_fill_caps = True
    s = cu.splines.new('BEZIER')
    s.bezier_points.add(len(t['path']) - 1)
    for q, at in zip(s.bezier_points, t['path']):
        q.co = at
        q.handle_left_type = q.handle_right_type = 'AUTO'
    s.use_cyclic_u = t.get('closed', False)
    o = bpy.data.objects.new('thing', cu)
    scene.collection.objects.link(o)
    return o


def words(t):
    cu = bpy.data.curves.new('text', 'FONT')
    cu.body = t['text']
    cu.align_x, cu.align_y = 'CENTER', 'CENTER'
    cu.extrude = t.get('thick', 0.1)
    cu.bevel_depth = min(0.02, t.get('bevel', 0))
    o = bpy.data.objects.new('thing', cu)
    scene.collection.objects.link(o)
    return o


def build(t):
    k, ops = t['shape'], bpy.ops.mesh
    if k == 'lathe':
        return lathe(t)
    if k == 'tube':
        return tube(t)
    if k == 'text':
        return words(t)
    if k == 'mesh':
        return mesh([tuple(v) for v in t['verts']], [tuple(f) for f in t['faces']])
    if k == 'cube':
        ops.primitive_cube_add(size=1)
    elif k == 'sphere':
        ops.primitive_uv_sphere_add(radius=0.5, segments=64, ring_count=32)
    elif k == 'cylinder':
        ops.primitive_cylinder_add(radius=0.5, depth=1, vertices=96)
    elif k == 'cone':
        ops.primitive_cone_add(radius1=0.5, depth=1, vertices=96)
    elif k == 'torus':
        ops.primitive_torus_add(major_radius=0.5, minor_radius=t.get('thick', 0.12), major_segments=96, minor_segments=32)
    else:
        ops.primitive_plane_add(size=1)
    return bpy.context.object


def soften(o):
    # Smooth to look at, but for the edges that are truly corners.
    if o.type == 'MESH':
        o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
        if hasattr(o.data, 'set_sharp_from_angle'):
            o.data.set_sharp_from_angle(angle=math.radians(40))


ROUND = {'sphere', 'cylinder', 'cone', 'torus', 'lathe', 'tube'}
made, cutters, hidden = [], {}, {n for t in S['things'] for n in t.get('cut', [])}


def bake(o):
    # One finished shape: copies share it, a hole can be cut in it or with it, and its true corners can be told.
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    if o.type == 'MESH':
        o.data = me
        o.modifiers.clear()
        return o
    b = bpy.data.objects.new(o.name, me)
    b.matrix_world = o.matrix_world
    scene.collection.objects.link(b)
    bpy.data.objects.remove(o)
    return b


# What is cut out is made first, finished, so that a rounded one makes a rounded hole.
for t in sorted(S['things'], key=lambda t: 'cut' in t):
    o = build(t)
    o.name = t.get('name', t['shape'])
    size = t.get('size', 1)
    o.scale = size if isinstance(size, list) else (size,) * 3
    o.rotation_euler = [math.radians(a) for a in t.get('turn', (0, 0, 0))]
    o.location = t.get('at', (0, 0, 0))
    paint = material(t)
    o.data.materials.append(paint)
    if t['shape'] in ROUND or t.get('smooth'):
        soften(o)
    if o.type != 'MESH':
        o = bake(o)
    elif t.get('bevel'):
        # Its own size taken in first, so that a flat box gets the same rounding on every edge.
        o.data.transform(Matrix.Diagonal(o.scale).to_4x4())
        o.scale = (1, 1, 1)
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width, mod.segments, mod.limit_method = t['bevel'], 4, 'ANGLE'
    if t.get('smooth') and t['shape'] not in ('tube', 'text'):
        mod = o.modifiers.new('smooth', 'SUBSURF')
        mod.levels = mod.render_levels = t['smooth']
    if t.get('cut'):
        holes = bpy.data.collections.new('holes')
        for n in t['cut']:
            for c in cutters[n]:
                holes.objects.link(c)
        mod = o.modifiers.new('cut', 'BOOLEAN')
        mod.operation, mod.operand_type, mod.collection = 'DIFFERENCE', 'COLLECTION', holes
    if o.modifiers:
        o = bake(o)
        if t.get('bevel') or t.get('cut'):
            soften(o)
            o.modifiers.new('normals', 'WEIGHTED_NORMAL').keep_sharp = True
    if not len(o.data.materials):
        o.data.materials.append(paint)
    all_of_it = [o]
    c = t.get('copies')
    if c:
        bpy.context.view_layer.update()
        place = o.matrix_world.copy()
        for i in range(1, c['count']):
            d = o.copy()
            scene.collection.objects.link(d)
            if 'step' in c:
                d.matrix_world = Matrix.Translation(Vector(c['step']) * i) @ place
            else:
                # Round an upright line through this point.
                mid = Matrix.Translation(Vector(c['ring']))
                d.matrix_world = mid @ Matrix.Rotation(2 * math.pi * i / c['count'], 4, 'Z') @ mid.inverted() @ place
            all_of_it.append(d)
    if t.get('name') in hidden:
        cutters[t['name']] = all_of_it
for o in (o for group in cutters.values() for o in group):
    o.hide_render = True
    o.hide_set(True)

bpy.context.view_layer.update()
corners = [o.matrix_world @ Vector(c) for o in scene.objects if not o.hide_render for c in o.bound_box]
lo = Vector([min(c[i] for c in corners) for i in range(3)])
hi = Vector([max(c[i] for c in corners) for i in range(3)])
mid, R = (lo + hi) / 2, max((hi - lo).length / 2, 0.01)

cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
scene.collection.objects.link(cam)
scene.camera = cam
view = S.get('camera')
cam.data.lens = (view or {}).get('lens', 50)
cam.data.sensor_width = 36
if view:
    cam.location, look = Vector(view['at']), Vector(view.get('look', mid))
else:
    half = math.atan(18 / cam.data.lens * S['height'] / S['width'])
    cam.location, look = mid + Vector((0.62, -1, 0.5)).normalized() * (R / math.sin(half) * 1.02), mid
aim = look - cam.location
cam.rotation_euler = (aim if aim.length > 1e-6 else Vector((0, 1, 0))).to_track_quat('-Z', 'Y').to_euler()
cam.data.clip_start, cam.data.clip_end = R / 1000, max(R, aim.length) * 1000

if S.get('floor'):
    floor = mesh([(-60 * R, -60 * R, 0), (60 * R, -60 * R, 0), (60 * R, 60 * R, 0), (-60 * R, 60 * R, 0)], [(0, 1, 2, 3)])
    floor.name = 'floor'
    floor.location = (mid.x, mid.y, lo.z - R * 0.001)
    floor.data.materials.append(material({'shape': 'floor', 'colour': S['floor'], 'rough': 0.6}))


def lamp(kind, towards, energy, tint, size=1.0):
    d = bpy.data.lights.new(kind, kind)
    d.color = tint
    if kind == 'AREA':
        d.size, d.energy = size * R, energy * R * R
    else:
        d.angle, d.energy = math.radians(size), energy
    o = bpy.data.objects.new('light', d)
    scene.collection.objects.link(o)
    way = Vector(towards).normalized()
    o.location = mid + way * 4 * R
    o.rotation_euler = (-way).to_track_quat('-Z', 'Y').to_euler()


mood = S.get('light', 'studio')
sky, power = {'studio': ('#dfe3ea', 0.5), 'day': ('#9cc8f2', 0.9), 'sunset': ('#f0a36b', 0.55), 'night': ('#0c1430', 0.5)}[mood]
if mood == 'studio':
    lamp('AREA', (-1, -1, 1.3), 260, (1, 0.96, 0.9), 2.5)
    lamp('AREA', (1.4, -0.6, 0.6), 80, (0.85, 0.92, 1), 3)
    lamp('AREA', (0.3, 1.3, 1), 200, (1, 1, 1), 1.5)
elif mood == 'day':
    lamp('SUN', (-0.6, -0.8, 1.2), 4, (1, 0.97, 0.9), 1)
elif mood == 'sunset':
    lamp('SUN', (-1, -0.5, 0.35), 4.5, (1, 0.6, 0.32), 2)
    lamp('AREA', (1.2, 0.8, 0.8), 60, (0.55, 0.6, 1), 3)
else:
    lamp('SUN', (0.6, -0.5, 1), 0.7, (0.6, 0.72, 1), 1)
world = bpy.data.worlds.new('world')
scene.world = world
world.use_nodes = True
back = next((n for n in world.node_tree.nodes if n.type == 'BACKGROUND'), None)
if back:
    back.inputs[0].default_value = colour(S.get('background', sky))
    back.inputs[1].default_value = 1 if S.get('background') and mood != 'night' else power


def attempt(where, key, *values):
    for v in values:
        try:
            setattr(where, key, v)
            return
        except (TypeError, AttributeError):
            pass


r = scene.render
if engine == 'EEVEE':
    attempt(r, 'engine', 'BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE')
    attempt(scene.eevee, 'taa_render_samples', 64)
    attempt(scene.eevee, 'use_raytracing', True)
else:
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 32
    # Some builds (Ubuntu's own) have no denoiser and refuse to draw with it on: a little grain there, and a picture.
    import _cycles
    scene.cycles.use_denoising = getattr(_cycles, 'with_openimagedenoise', True)
r.resolution_x, r.resolution_y, r.resolution_percentage = S['width'], S['height'], 100
r.image_settings.file_format = 'PNG'
attempt(scene.view_settings, 'look', 'AgX - Medium High Contrast', 'Medium High Contrast')
r.filepath = os.path.join(folder, 'picture.png')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, 'scene.blend'), compress=True)
bpy.ops.render.render(write_still=True)
`;
