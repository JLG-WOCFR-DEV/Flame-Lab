// Unit dodecahedron from Three.js DodecahedronGeometry(1, 0), as in coalBed.ts.
const vertices = array(vec3f(0,0.3568221,0.93417233),
vec3f(0.57735026,0.57735026,0.57735026),
vec3f(-0.57735026,0.57735026,0.57735026),
vec3f(0.3568221,0.93417233,0),
vec3f(-0.3568221,0.93417233,0),
vec3f(0.93417233,0,0.3568221),
vec3f(0.93417233,0,-0.3568221),
vec3f(0.57735026,0.57735026,-0.57735026),
vec3f(0.57735026,-0.57735026,-0.57735026),
vec3f(0,-0.3568221,-0.93417233),
vec3f(0,0.3568221,-0.93417233),
vec3f(-0.57735026,-0.57735026,-0.57735026),
vec3f(-0.93417233,0,-0.3568221),
vec3f(-0.57735026,0.57735026,-0.57735026),
vec3f(-0.3568221,-0.93417233,0),
vec3f(-0.57735026,-0.57735026,0.57735026),
vec3f(-0.93417233,0,0.3568221),
vec3f(0,-0.3568221,0.93417233),
vec3f(0.3568221,-0.93417233,0),
vec3f(0.57735026,-0.57735026,0.57735026));
const indices = array<u32,108>(
0,1,2,1,3,2,3,4,2,5,6,1,6,7,1,7,3,1,8,9,6,9,10,6,10,7,6,11,12,9,12,13,9,13,10,9,14,15,11,15,16,11,16,12,11,10,13,7,13,4,7,4,3,7,12,16,13,16,2,13,2,4,13,15,17,16,17,0,16,0,2,16,18,14,8,14,11,8,11,9,8,17,19,0,19,5,0,5,1,0,19,18,5,18,8,5,8,6,5,14,18,15,18,19,15,19,17,15);
struct Cell { center_size: vec4f, ash_angle_heat: vec4f }
struct Bed { camera: mat4x4f, cells: array<Cell,256> }
@group(0) @binding(0) var<uniform> bed: Bed;
struct Vertex { @builtin(position) position: vec4f, @location(0) color: vec3f }
@vertex fn coal(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32) -> Vertex {
  let cell = bed.cells[i%256];
  let cap = i>=256;
  let size = cell.center_size.w;
  let ash = cell.ash_angle_heat.x;
  let angle = cell.ash_angle_heat.y;
  let heat = cell.ash_angle_heat.z;
  let p = vertices[indices[v]]*size*select(vec3f(1.3,0.7,1),vec3f(ash*1.35,0.52,ash),cap);
  let tilted = vec3f(cos(0.1)*p.x-sin(0.1)*p.y,sin(0.1)*p.x+cos(0.1)*p.y,p.z);
  let offset = vec3f(cos(angle)*tilted.x+sin(angle)*tilted.z,tilted.y,-sin(angle)*tilted.x+cos(angle)*tilted.z);
  let pos = cell.center_size.xyz+offset+vec3f(0,select(0.,size*0.31,cap),0);
  let hot = vec3f(0.014+0.68*pow(heat,1.5),0.004+0.026*pow(heat,4),0.003+0.004*pow(heat,4));
  return Vertex(bed.camera*vec4f(pos,1),select(hot,(0.045+ash*0.07)*vec3f(1,0.92,0.84),cap));
}
@fragment fn color(v:Vertex)->@location(0) vec4f { return vec4f(v.color,1); }
