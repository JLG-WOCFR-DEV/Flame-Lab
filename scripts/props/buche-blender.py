"""C55: original split-free firewood log, built procedurally in Blender (no third-party asset).

Run headless:  Blender -b --factory-startup --python scripts/props/buche-blender.py -- <out.glb> [preview.png]
Unit model: radius 1 and half-length 1 along Blender Z (glTF/Three +Y); each recipe log scales it to
its capsule (radius r, half-length (|b - a| + r) / 2). Linear vertex colours carry bark, char and the
sawn end grain (the material colour stays white); their alpha is an ember mask for the glow.
Everything is visual, not a wood model.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector, noise

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGS[0] if ARGS else "buche-v1.glb"
PREVIEW = ARGS[1] if len(ARGS) > 1 else None

RADIAL = 48          # side columns, closed ring
LENGTH = 16          # side bands along the axis
# Bark edge, sapwood, then alternating late/early growth rings towards the pith.
CAP_RINGS = [1.0, 0.93, 0.84, 0.70, 0.56, 0.42, 0.28]
ASPECT = 5.5         # nominal half-length / radius of the Bois logs
SEED = 55

noise.seed_set(SEED)


def srgb(hex_value):
    """sRGB hex -> linear RGB, as glTF COLOR_0 expects."""
    out = []
    for i in (0, 2, 4):
        c = int(hex_value[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return Vector(out)


# Close to the former uniform #3b2a1f: the fire light and ember glow dominate in the scene.
BARK = srgb("45332a")
GROOVE = srgb("1c140e")
CHAR = srgb("0a0807")
SAPWOOD = srgb("a3815a")
EARLY = srgb("94704a")
LATE = srgb("6e4e33")
PITH = srgb("4a3220")


def mix(a, b, t):
    return a.lerp(b, max(0.0, min(1.0, t)))


def bark_field(theta, z):
    """Lengthwise ridges plus a slow bulge, both continuous around the seam."""
    p = Vector((math.cos(theta) * 4.5, math.sin(theta) * 4.5, z * ASPECT * 0.22))
    ridge = 1.0 - abs(noise.noise(Vector((p.x, p.y, p.z * 0.3))))
    ridge = ridge ** 2.5
    fine = noise.noise(Vector((p.x * 5.0, p.y * 5.0, p.z * 1.2)))
    bulge = noise.noise(Vector((p.x * 0.5, p.y * 0.5, p.z * 0.25 + 7.0)))
    return ridge, fine, bulge


def side_radius(theta, z):
    ridge, fine, bulge = bark_field(theta, z)
    radius = 1.0 + 0.11 * ridge + 0.012 * fine + 0.04 * bulge - 0.055
    # Chipped bark edge at the sawn ends.
    edge = max(0.0, abs(z) - 0.965) / 0.035
    return radius * (1.0 - 0.05 * edge * edge), ridge, fine


def axis_offset(z):
    """A gentle, deterministic bow so the three instances do not look turned."""
    return Vector((0.05 * math.sin(math.pi * (z + 1) * 0.5), 0.02 * math.sin(math.pi * z), 0.0))


def cap_z(sign, x, y):
    """Slightly oblique saw cut."""
    return sign * (1.0 + 0.025 * x * sign - 0.012 * y)


def ember_mask(theta, z, ridge):
    """0..1 glow weight: deep furrows, mostly on the underside, broken into patches."""
    p = Vector((math.cos(theta), math.sin(theta), z * ASPECT * 0.3))
    patches = 0.5 + 0.5 * noise.noise(Vector((p.x * 2.0 + 5.0, p.y * 2.0, p.z * 0.8)))
    underside = 0.5 - 0.5 * math.sin(theta)
    furrow = (1.0 - ridge) ** 2.5
    return max(0.0, min(1.0, 1.6 * furrow * (0.2 + 0.8 * underside) * patches ** 1.5))


def bark_colour(theta, z, ridge, fine):
    p = Vector((math.cos(theta), math.sin(theta), z * ASPECT * 0.3))
    colour = mix(GROOVE, BARK, ridge * 1.15 + 0.1 * fine)
    char = noise.noise(Vector((p.x * 1.3, p.y * 1.3 + 3.0, p.z * 0.6)))
    # Fire sits under and between the logs: more char on the lower half.
    underside = 0.5 - 0.5 * math.sin(theta)
    return mix(colour, CHAR, 0.3 * underside ** 2 + 1.2 * max(0.0, char - 0.25))


def grain_colour(t, angle):
    shade = 1.0 + 0.08 * noise.noise(Vector((math.cos(angle) * 3, math.sin(angle) * 3, t * 9)))
    if t > 0.95:
        return BARK * shade
    if t > 0.9:
        return mix(SAPWOOD, BARK, 0.35) * shade
    if t > 0.8:
        return SAPWOOD * shade
    index = CAP_RINGS.index(t)
    return (LATE if index % 2 else EARLY) * shade


def build():
    bm = bmesh.new()
    colours = []
    embers = []

    def vert(position, colour, ember=0.0):
        colours.append(colour)
        embers.append(ember)
        return bm.verts.new(position)

    side = []
    for j in range(LENGTH + 1):
        z = -1.0 + 2.0 * j / LENGTH
        row = []
        for i in range(RADIAL):
            theta = 2 * math.pi * i / RADIAL
            radius, ridge, fine = side_radius(theta, z)
            offset = axis_offset(z)
            x, y = math.cos(theta) * radius, math.sin(theta) * radius
            zz = cap_z(1, x, y) if j == LENGTH else cap_z(-1, x, y) if j == 0 else z
            row.append(vert(Vector((x + offset.x, y + offset.y, zz)), bark_colour(theta, z, ridge, fine), ember_mask(theta, z, ridge)))
        side.append(row)
    for j in range(LENGTH):
        for i in range(RADIAL):
            k = (i + 1) % RADIAL
            bm.faces.new((side[j][i], side[j][k], side[j + 1][k], side[j + 1][i]))

    for sign, j in ((-1, 0), (1, LENGTH)):
        z = float(sign)
        offset = axis_offset(z)
        rings = []
        for t in CAP_RINGS:
            ring = []
            for i in range(RADIAL):
                theta = 2 * math.pi * i / RADIAL
                radius, _, _ = side_radius(theta, z)
                x, y = math.cos(theta) * radius * t, math.sin(theta) * radius * t
                # Glowing bark edge on the sawn face, fading into the sapwood.
                flicker = 0.5 + 0.5 * noise.noise(Vector((math.cos(theta) * 3, math.sin(theta) * 3, sign * 4.0)))
                rim = (0.55 + 0.45 * flicker) if t == 1.0 else 0.3 * flicker if t == CAP_RINGS[1] else 0.0
                ring.append(vert(Vector((x + offset.x, y + offset.y, cap_z(sign, x, y))), grain_colour(t, theta), rim))
            rings.append(ring)
        centre = vert(Vector((offset.x, offset.y, cap_z(sign, 0, 0))), PITH)
        for a, b in zip(rings, rings[1:]):
            for i in range(RADIAL):
                k = (i + 1) % RADIAL
                quad = (a[i], a[k], b[k], b[i])
                bm.faces.new(quad if sign > 0 else quad[::-1])
        for i in range(RADIAL):
            k = (i + 1) % RADIAL
            tri = (rings[-1][i], rings[-1][k], centre)
            bm.faces.new(tri if sign > 0 else tri[::-1])

    bm.normal_update()
    mesh = bpy.data.meshes.new("buche")
    bm.to_mesh(mesh)
    bm.free()
    attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    # Alpha carries the ember mask (glow weight), not opacity.
    for index, (colour, ember) in enumerate(zip(colours, embers)):
        attribute.data[index].color = (*colour, ember)
    mesh.color_attributes.active_color = attribute
    # Caps own their vertices, so the sawn faces keep a hard edge against the bark.
    for polygon in mesh.polygons:
        polygon.use_smooth = abs(polygon.normal.z) < 0.7
    obj = bpy.data.objects.new("buche", mesh)
    bpy.context.scene.collection.objects.link(obj)

    material = bpy.data.materials.new("buche")
    material.use_nodes = True
    bsdf = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    attribute_node = material.node_tree.nodes.new("ShaderNodeVertexColor")
    attribute_node.layer_name = "Col"
    material.node_tree.links.new(attribute_node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    mesh.materials.append(material)
    return obj


def export(obj):
    for other in bpy.context.scene.objects:
        other.select_set(other == obj)
    bpy.context.view_layer.objects.active = obj
    options = {
        "filepath": OUT, "export_format": "GLB", "use_selection": True, "export_yup": True,
        "export_normals": True, "export_texcoords": False, "export_materials": "EXPORT",
        "export_apply": True,
    }
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    if "export_vertex_color" in props:
        options["export_vertex_color"] = "ACTIVE"
    elif "export_colors" in props:
        options["export_colors"] = True
    bpy.ops.export_scene.gltf(**options)
    print(f"C55 buche: {len(obj.data.vertices)} vertices, {len(obj.data.polygons)} faces -> {OUT}")


def preview(obj):
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = next((e for e in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES") if e in engines), engines[0])
    scene.render.resolution_x, scene.render.resolution_y = 1200, 700
    scene.render.filepath = PREVIEW
    obj.scale = (0.065, 0.065, 0.065 * ASPECT)
    obj.rotation_euler = (math.radians(90), 0, math.radians(25))
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    camera.location = (0.9, -1.25, 0.55)
    direction = Vector((0, 0, 0)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 5.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    scene.collection.objects.link(sun)
    world = scene.world or bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.08, 0.08, 0.09, 1)
    bpy.ops.render.render(write_still=True)
    print(f"C55 preview -> {PREVIEW}")


for leftover in list(bpy.data.objects):
    bpy.data.objects.remove(leftover)
log = build()
export(log)
if PREVIEW:
    preview(log)
