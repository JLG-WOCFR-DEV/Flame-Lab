"""Import the received PNG/atlas in Blender and save a reusable material scene.

Explicit offline QA only. No interaction with an existing Blender document.
Run: Blender --background --factory-startup --python this.py -- REPORT_JSON
"""
import hashlib
import json
import sys
from pathlib import Path
import bpy

report_path = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
source_report = json.loads(report_path.read_text())
assert source_report['result'] == 'PASS'
folder = report_path.parent
out = folder / 'blender'
out.mkdir(exist_ok=True)
images = []
for item in source_report['images']:
    path = folder / item['fileName']
    assert hashlib.sha256(path.read_bytes()).hexdigest() == item['sha256']
    image = bpy.data.images.load(str(path), check_existing=False)
    image.alpha_mode = 'STRAIGHT'
    assert list(image.size) == [item['width'], item['height']]
    images.append(image)

scene = bpy.context.scene
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

def material_plane(name, image, location, scale=(1, 1), offset=(0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=2, location=location, rotation=(1.5707963267948966, 0, 0))
    plane = bpy.context.object
    plane.name = name
    plane.scale.x = image.size[0] * scale[0] / (image.size[1] * scale[1])
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    uv = nodes.new('ShaderNodeTexCoord')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (scale[0], scale[1], 1)
    mapping.inputs['Location'].default_value = (offset[0], offset[1], 0)
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    texture.extension = 'CLIP'
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    shader.inputs['Roughness'].default_value = 1
    output = nodes.new('ShaderNodeOutputMaterial')
    links.new(uv.outputs['UV'], mapping.inputs['Vector'])
    links.new(mapping.outputs['Vector'], texture.inputs['Vector'])
    links.new(texture.outputs['Color'], shader.inputs['Base Color'])
    links.new(texture.outputs['Alpha'], shader.inputs['Alpha'])
    links.new(shader.outputs['BSDF'], output.inputs['Surface'])
    plane.data.materials.append(material)
    return plane

material_plane('PNG opaque reçu', images[0], (-5, 0, 2))
material_plane('PNG alpha reçu', images[1], (-5, 0, -1))
meta = source_report['sidecar']
assert meta['options']['frameCount'] == 4 and meta['options']['fps'] == 24
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 4
frames = []
for frame in meta['frames']:
    index = frame['index']
    col, row = index % meta['options']['columns'], index // meta['options']['columns']
    # Blender UV starts at the bottom; export atlas order starts at the top.
    scale = (1 / meta['options']['columns'], 1 / meta['rows'])
    offset = (col * scale[0], (meta['rows'] - row - 1) * scale[1])
    plane = material_plane(f"Frame {index} — {frame['simulationTime']:.6f} s", images[2],
                           (col * 3.4, 0, 2 - row * 3), scale, offset)
    plane['export_simulation_step'] = frame['simulationStep']
    plane['export_simulation_time'] = frame['simulationTime']
    frames.append({'index': index, 'uvScale': scale, 'uvOffset': offset})

# Compose the real imported still against two plates through Blender's pixel
# buffer and image encoder. This is a consumer smoke test, not render parity.
alpha = images[1]
pixels = list(alpha.pixels[:])
scene.view_settings.view_transform = 'Standard'
for label, background in [('light', (0.82, 0.80, 0.76)), ('dark', (0.02, 0.025, 0.035))]:
    result = bpy.data.images.new(f'Composition {label}', width=alpha.size[0], height=alpha.size[1], alpha=True)
    composed = [0.0] * len(pixels)
    for i in range(0, len(pixels), 4):
        a = pixels[i + 3]
        composed[i:i + 4] = [pixels[i + c] * a + background[c] * (1 - a) for c in range(3)] + [1.0]
    result.pixels.foreach_set(composed)
    result.save_render(str(out / f'still-{label}.png'), scene=scene)

for image in images:
    image.pack()
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'flame-export-import.blend'))
result = {'result': 'PASS', 'consumer': bpy.app.version_string,
          'sourceBuildId': source_report['buildId'], 'images': [dict(name=i.name, size=list(i.size), alphaMode=i.alpha_mode) for i in images],
          'fps': scene.render.fps, 'frames': frames, 'blend': 'flame-export-import.blend',
          'limitations': ['Offline import/material UV mapping and pixel composition only; no animation render or Niagara import.']}
(out / 'report.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
