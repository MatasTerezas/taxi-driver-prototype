"""
Town kit build (phase 8, DESIGN §13, docs/ART.md): Kenney CC0 kits -> art/town.blend -> art/town.raw.glb.

Run inside Blender (Blender MCP: TOWN_REPO = r"<repo>"; exec(open(r"<repo>/art/town_build.py").read())), then
`npm run assets:town`.
The zips go in art/kits/<pack>/ (gitignored) and are unpacked to art/kits/<pack>/x/.

Per piece: import, join, sample each face's colour from the kit's atlas or flat material, remap it to our palette
(ART.md), drop the ground-facing bottom faces, dissolve coplanar faces within one colour, triangulate, write one
`Color` attribute, scale to metres (1 unit = 1 m), origin at the base centre, one `Palette` material.
White (#FFFFFF) is a key: the game swaps it for a per-instance colour (roofs, tree crowns, bushes).
"""
import bpy, bmesh, colorsys, os
from mathutils import Vector

# Exec'd through Blender MCP (no __file__): the caller sets TOWN_REPO = r"<repo>" before exec, or art/town.blend
# is the open file.
REPO = globals().get("TOWN_REPO") or (os.path.dirname(os.path.dirname(bpy.data.filepath)) if bpy.data.filepath else None)
if not REPO:
    raise RuntimeError("Set TOWN_REPO to the repository root before running town_build.py")
K = os.path.join(REPO, "art", "kits")

# name: (pack, file, scale rule). Scale rules: ('xyz', sx, sy, sz) in Blender axes, ('fit', metres across the
# footprint's longer side), ('height', metres tall).
PIECES = {
    "Road_Straight": ("city-kit-roads", "road-straight", ("xyz", 10, 10, 0.5)),
    "Road_Cross": ("city-kit-roads", "road-crossroad", ("xyz", 10, 10, 0.5)),
    "Road_T": ("city-kit-roads", "road-intersection", ("xyz", 10, 10, 0.5)),
    "Road_Corner": ("city-kit-roads", "road-bend-square", ("xyz", 10, 10, 0.5)),
    "Road_End": ("city-kit-roads", "road-end", ("xyz", 10, 10, 0.5)),
    "Lamp": ("city-kit-roads", "light-square", ("height", 5.2)),
    "House_A": ("city-kit-suburban", "building-type-a", ("fit", 7.4)),
    "House_H": ("city-kit-suburban", "building-type-h", ("fit", 7.4)),
    "House_I": ("city-kit-suburban", "building-type-i", ("fit", 7.4)),
    "House_M": ("city-kit-suburban", "building-type-m", ("fit", 7.4)),
    "Parasol": ("city-kit-commercial", "detail-parasol-a", ("height", 2.8)),
    "Tree_Round": ("nature-kit", "tree_default", ("height", 5.4)),
    "Tree_Oak": ("nature-kit", "tree_oak", ("height", 4.6)),
    "Tree_Fat": ("nature-kit", "tree_fat", ("height", 4.0)),
    "Bush": ("nature-kit", "plant_bushLarge", ("fit", 1.8)),
    "Flowers_Red": ("nature-kit", "flower_redA", ("height", 0.7)),
    "Flowers_Yellow": ("nature-kit", "flower_yellowA", ("height", 0.6)),
    "Rock": ("nature-kit", "rock_smallA", ("fit", 1.3)),
}

KEY = (1.0, 1.0, 1.0)
# Road atlas swatches -> asphalt / road edge / lane mark (ART.md palette).
# Phase 9: the kit's 1 m sidewalk strip along a road tile's closed sides is drivable in the game (the whole
# 10 m tile is road; the kerb is the next tile's slab, quay or hedge), so it is drawn as a darker asphalt edge
# band (#4A4E5B), and the kit's inner gutter band becomes plain asphalt. Roads are flattened to one plane
# (ROAD_FLAT), so no curb face stands up inside the drivable area.
ROAD = {
    "#7D829C": "#5C6170", "#666B80": "#555968", "#515566": "#555968", "#BDC6EE": "#4A4E5B", "#A0A8C9": "#4A4E5B",
    "#A8B0D3": "#F3EFE2", "#B3BBE0": "#F3EFE2", "#9299B7": "#C9C1B3", "#8E95B3": "#C9C1B3",
}
ROAD_FLAT = True


def hx(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def tohex(c):
    return "#%02X%02X%02X" % tuple(round(max(0, min(1, x)) * 255) for x in c)


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def lin2srgb(c):
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def map_city(name, c):
    h = tohex(c)
    r, g, b = c
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    if name.startswith("Road"):
        return hx(ROAD.get(h, "#5C6170"))
    if name == "Lamp":
        return hx("#FFF3CF") if l > 0.97 else hx("#4A4E5B")
    if g > r + 0.12 and g >= b:  # the kit's green roofs / leaves
        if name.startswith("House"):
            return KEY
        return hx("#5E9E4C") if l < 0.42 else hx("#6FB35A")
    if abs(hh - 0.05) < 0.05 and s > 0.4:  # brick, doors, chimneys
        return hx("#E07B54")
    if 0.55 < hh < 0.66 and s > 0.5 and l > 0.6:  # window glass
        return hx("#BCD6EE")
    if l > 0.75:  # walls: a warm cream ramp that keeps the kit's light/shade steps
        return lerp(hx("#E9DCC6"), hx("#FFF6E0"), min(1, (l - 0.75) / 0.22))
    # blue-grey trim, frames, foundations: three steps, slightly warmer than the kit
    t = max(0, min(1, (l - 0.2) / 0.4))
    t = round(t * 2) / 2
    return lerp(hx("#3A3A48"), hx("#7A7A86"), t)


def map_nature(name, c):
    h = tohex(c)
    if h in ("#70E6D6", "#73EDDD"):  # leaves and grass: tinted per instance in game
        return KEY
    if h == "#F2BE9E":  # the kit's bark / dirt
        return hx("#B9B2A6") if name == "Rock" else hx("#8A6448")
    if h == "#F19398":
        return hx("#F2828A")
    if h == "#FFD990":
        return hx("#FFD76A")
    return c


_px = {}


def face_colour(mat, uv):
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    inp = bsdf.inputs["Base Color"]
    if inp.is_linked:
        n = inp.links[0].from_node
        while n.type != "TEX_IMAGE":
            n = next(l.from_node for i in n.inputs for l in i.links)
        img = n.image
        if img.name not in _px:
            _px[img.name] = (img.size[0], img.size[1], list(img.pixels))
        w, h, px = _px[img.name]
        x = min(w - 1, max(0, int((uv[0] % 1.0) * w)))
        y = min(h - 1, max(0, int((uv[1] % 1.0) * h)))
        i = (y * w + x) * 4
        return tuple(px[i:i + 3])  # atlas pixels are sRGB already
    c = inp.default_value
    return tuple(lin2srgb(x) for x in c[:3])  # node colours are linear


def palette_material():
    m = bpy.data.materials.get("Palette")
    if m:
        return m
    m = bpy.data.materials.new("Palette")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1.0
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Color"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def build_piece(name, pack, fn, rule):
    folder = "GLTF format" if pack == "nature-kit" else "GLB format"
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(K, pack, "x", "Models", folder, fn + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    for o in new:
        if o != ob and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = name
    ob.data.name = name
    me = ob.data

    # 1. colour per face, sampled before any edit
    uvl = me.uv_layers.active
    nature = pack == "nature-kit"
    finals = []
    for p in me.polygons:
        if uvl:
            u = sum(uvl.data[li].uv[0] for li in p.loop_indices) / p.loop_total
            v = sum(uvl.data[li].uv[1] for li in p.loop_indices) / p.loop_total
        else:
            u = v = 0
        c = face_colour(me.materials[p.material_index], (u, v))
        finals.append((map_nature if nature else map_city)(name, c))
    keys = sorted(set(tohex(c) for c in finals))
    me.materials.clear()
    for k in keys:
        me.materials.append(bpy.data.materials.get("tmp" + k) or bpy.data.materials.new("tmp" + k))
    for p, c in zip(me.polygons, finals):
        p.material_index = keys.index(tohex(c))

    # 2. trim: bottom faces on the ground are never seen; merge coplanar faces of one colour
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    down = [f for f in bm.faces if f.normal.z < -0.99 and min(v.co.z for v in f.verts) < 1e-3]
    bmesh.ops.delete(bm, geom=down, context="FACES")
    if ROAD_FLAT and name.startswith("Road"):
        # one plane: the curb's side faces collapse and are dropped, the sidewalk top drops to road level
        for v in bm.verts:
            v.co.z = 0.0
        bm.normal_update()
        flat = [f for f in bm.faces if f.calc_area() < 1e-6 or f.normal.z < 0.5]
        bmesh.ops.delete(bm, geom=flat, context="FACES")
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=0.0175, verts=bm.verts, edges=bm.edges, delimit={"MATERIAL"})
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()

    # 3. one colour attribute (sRGB bytes) from the face's colour key
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    attr = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
    for p in me.polygons:
        c = hx(keys[p.material_index])
        for li in p.loop_indices:
            attr.data[li].color_srgb = (c[0], c[1], c[2], 1.0)
    me.materials.clear()
    me.materials.append(palette_material())
    for uv in list(me.uv_layers):
        me.uv_layers.remove(uv)

    # 4. metres, origin at the base centre
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    dx, dy, dz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
    if rule[0] == "xyz":
        s = Vector(rule[1:])
    elif rule[0] == "fit":
        k = rule[1] / max(dx, dy)
        s = Vector((k, k, k))
    else:
        k = rule[1] / dz
        s = Vector((k, k, k))
    cx, cy, z0 = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, min(zs)
    for v in me.vertices:
        v.co = Vector(((v.co.x - cx) * s.x, (v.co.y - cy) * s.y, (v.co.z - z0) * s.z))
    me.update()
    return ob, len(me.polygons)


def run():
    bpy.ops.wm.read_homefile(use_empty=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for b in list(coll):
            coll.remove(b)
    report = []
    x = 0.0
    for name, (pack, fn, rule) in PIECES.items():
        ob, tris = build_piece(name, pack, fn, rule)
        # sizes from the vertices (an object's bounding box is stale until the depsgraph updates)
        ext = [max(v.co[i] for v in ob.data.vertices) - min(v.co[i] for v in ob.data.vertices) for i in range(3)]
        report.append(f"{name}: {tris} tris, {ext[0]:.2f} x {ext[1]:.2f} x {ext[2]:.3f} m")
        # laid out in a row for previews; the export drops object positions (the game reads geometry only)
        ob.location.x = x
        x += 14
    for m in list(bpy.data.materials):
        if m.name.startswith("tmp"):
            bpy.data.materials.remove(m)
    # Same sun as the cab file (ART.md): toward the sun (game) (-0.45, 1, 0.35) -> Blender (-0.45, -0.35, 1).
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = Vector((-0.45, -0.35, 1.0)).to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(sun)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, "art", "town.blend"))
    # export at the origin: every piece's own geometry, no node offsets
    saved = {o.name: o.location.copy() for o in bpy.data.objects if o.type == "MESH"}
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.data.objects:
        if o.type == "MESH":
            o.location = (0, 0, 0)
            o.select_set(True)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    # The exporter reads the active object; MCP runs this from a timer, outside any window context.
    win = bpy.context.window_manager.windows[0]
    with bpy.context.temp_override(window=win, screen=win.screen, view_layer=bpy.context.view_layer,
                                   active_object=meshes[0], selected_objects=meshes):
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(REPO, "art", "town.raw.glb"),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_vertex_color="ACTIVE",
            export_materials="EXPORT",
            export_normals=True,
            export_texcoords=False,
        )
    for n, loc in saved.items():
        bpy.data.objects[n].location = loc
    print("\n".join(report))


run()
