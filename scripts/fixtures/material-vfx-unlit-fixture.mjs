/** Original twelve-triangle GLB, without normals, for the supported unlit material path. */
export function materialVfxUnlitFixture(){
 const vertices=[[-.5,-.5,-.5],[.5,-.5,-.5],[.5,.5,-.5],[-.5,.5,-.5],[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]];
 const faces=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[3,7,6],[3,6,2],[0,4,7],[0,7,3],[1,2,6],[1,6,5]];
 const positions=new Float32Array(faces.flatMap(face=>face.flatMap(i=>vertices[i]))),binary=Buffer.from(positions.buffer);
 const bufferViews=faces.map((_,i)=>({buffer:0,byteOffset:i*36,byteLength:36,target:34962}));
 const accessors=faces.map((face,i)=>({bufferView:i,componentType:5126,count:3,type:'VEC3',min:[0,1,2].map(a=>Math.min(...face.map(v=>vertices[v][a]))),max:[0,1,2].map(a=>Math.max(...face.map(v=>vertices[v][a])))}));
 const document={asset:{version:'2.0',generator:'Flame Lab original twelve-surface unlit fixture v1'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'Objet GLB original'}],
  meshes:[{primitives:faces.map((_,i)=>({attributes:{POSITION:i},material:0}))}],materials:[{name:'Unlit blue',pbrMetallicRoughness:{baseColorFactor:[.3,.55,.8,1],metallicFactor:0,roughnessFactor:1},doubleSided:true,extensions:{KHR_materials_unlit:{}}}],
  extensionsUsed:['KHR_materials_unlit'],buffers:[{byteLength:binary.length}],bufferViews,accessors};
 const text=Buffer.from(JSON.stringify(document)),json=Buffer.alloc(Math.ceil(text.length/4)*4,32);text.copy(json);
 const header=Buffer.alloc(12),j=Buffer.alloc(8),bin=Buffer.alloc(8);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+json.length+8+binary.length,8);j.writeUInt32LE(json.length);j.writeUInt32LE(0x4e4f534a,4);bin.writeUInt32LE(binary.length);bin.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([header,j,json,bin,binary]);
}
