"""Import native received PNGs as an actual Blender image sequence, render CPU previews.
Usage: Blender --background --factory-startup --python this.py -- REPORT_JSON
"""
import hashlib
import json
import sys
from pathlib import Path
import bpy

path=Path(sys.argv[sys.argv.index('--')+1]).resolve()
source=json.loads(path.read_text());assert source['result']=='PASS'
folder=path.parent;meta=source['manifest'];out=folder/'blender-sequence';out.mkdir(exist_ok=True)
for item in source['frames']:
    data=(folder/'received-sequence'/item['fileName']).read_bytes()
    assert hashlib.sha256(data).hexdigest()==item['sha256']
scene=bpy.context.scene
for obj in list(bpy.data.objects):bpy.data.objects.remove(obj,do_unlink=True)
first=folder/'received-sequence'/meta['frames'][0]['fileName']
image=bpy.data.images.load(str(first),check_existing=False);validated_size=list(image.size);assert validated_size==meta['frameSize']
image.source='SEQUENCE';image.alpha_mode='STRAIGHT'
material=bpy.data.materials.new('Séquence PNG Flame Lab');material.use_nodes=True
nodes=material.node_tree.nodes;links=material.node_tree.links;nodes.clear()
texture=nodes.new('ShaderNodeTexImage');texture.image=image
texture.image_user.frame_duration=meta['frameCount'];texture.image_user.frame_start=1;texture.image_user.frame_offset=0;texture.image_user.use_auto_refresh=True
emission=nodes.new('ShaderNodeEmission');transparent=nodes.new('ShaderNodeBsdfTransparent');mix=nodes.new('ShaderNodeMixShader');output=nodes.new('ShaderNodeOutputMaterial')
links.new(texture.outputs['Color'],emission.inputs['Color']);links.new(texture.outputs['Alpha'],mix.inputs[0]);links.new(transparent.outputs[0],mix.inputs[1]);links.new(emission.outputs[0],mix.inputs[2]);links.new(mix.outputs[0],output.inputs['Surface'])
aspect=meta['frameSize'][0]/meta['frameSize'][1]
bpy.ops.mesh.primitive_plane_add(size=2);plane=bpy.context.object;plane.scale.x=aspect;plane.data.materials.append(material)
bpy.ops.object.camera_add(location=(0,0,3));camera=bpy.context.object;camera.data.type='ORTHO';camera.data.ortho_scale=2*max(1,aspect);scene.camera=camera
scene.render.engine='CYCLES';scene.cycles.device='CPU';scene.cycles.samples=8;scene.render.film_transparent=True
scene.render.resolution_x=640;scene.render.resolution_y=round(640/aspect);scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA';scene.render.image_settings.color_depth='8'
scene.render.fps=round(meta['fps']);scene.render.fps_base=1;scene.frame_start=1;scene.frame_end=meta['frameCount'];scene.view_settings.view_transform='Standard'
previews=[]
for frame in [2,12,24]:
    scene.frame_set(frame);scene.render.filepath=str(out/f'frame-{frame:04d}.png');bpy.ops.render.render(write_still=True)
    result=Path(scene.render.filepath);previews.append({'frame':frame,'simulationTime':meta['frames'][frame-1]['simulationTime'],'file':result.name,'sha256':hashlib.sha256(result.read_bytes()).hexdigest()})
assert len({p['sha256'] for p in previews})==3
image.filepath='//../received-sequence/'+meta['frames'][0]['fileName']
scene.frame_set(1);bpy.ops.wm.save_as_mainfile(filepath=str(out/'flame-lab-png-sequence.blend'))
report={'result':'PASS','consumer':bpy.app.version_string,'sourceBuildId':source['buildId'],'nativeReportSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'imageSource':image.source,'alphaMode':image.alpha_mode,'imageSize':validated_size,'fps':scene.render.fps,'frameDuration':texture.image_user.frame_duration,'frameStart':texture.image_user.frame_start,'previews':previews,'blend':'flame-lab-png-sequence.blend','limitations':['CPU image-sequence material import and three renders; no full 24-frame animation render, physical calibration or Windows GPU claim.']}
bpy.ops.wm.open_mainfile(filepath=str(out/'flame-lab-png-sequence.blend'))
reopened=next(i for i in bpy.data.images if i.source=='SEQUENCE')
assert Path(bpy.path.abspath(reopened.filepath)).resolve()==first.resolve()
assert Path(bpy.path.abspath(reopened.filepath)).is_file()
assert bpy.context.scene.render.fps==meta['fps'] and bpy.context.scene.frame_end==meta['frameCount']
report['blendReopened']=True
(out/'report.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
