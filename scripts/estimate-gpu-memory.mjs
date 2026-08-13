#!/usr/bin/env node

const mib = (bytes) => bytes / 1024 / 1024;
const formatBytes = {
  r16float: 2,
  r32float: 4,
  rg16float: 4,
  rgba16float: 8,
  rgba32float: 16,
};

function texture2d(width, height, format, count = 1) {
  return width * height * formatBytes[format] * count;
}

function texture3d(width, height, depth, format, count = 1) {
  return width * height * depth * formatBytes[format] * count;
}

function planar2d(width = 512, height = 512) {
  const groups = {
    'velocity MAC ping-pong': texture2d(width + 1, height, 'r32float', 2) + texture2d(width, height + 1, 'r32float', 2),
    'scalar ping-pong': texture2d(width, height, 'rgba16float', 2),
    'BFECC velocity scratch': texture2d(width + 1, height, 'r32float', 2) + texture2d(width, height + 1, 'r32float', 2),
    'BFECC scalar scratch': texture2d(width, height, 'rgba16float', 2),
    'divergence and curl': texture2d(width, height, 'r32float', 2),
    'HDR output': texture2d(width, height, 'rgba16float'),
  };

  let levelWidth = width;
  let levelHeight = height;
  let level = 0;
  let multigrid = 0;
  while (true) {
    multigrid += texture2d(levelWidth, levelHeight, 'r32float', 2); // pressure pair
    multigrid += texture2d(levelWidth, levelHeight, 'r32float'); // sdf
    if (level > 0) multigrid += texture2d(levelWidth, levelHeight, 'r32float'); // rhs
    if (Math.min(levelWidth, levelHeight) <= 10) break;
    levelWidth = Math.max(1, Math.ceil(levelWidth / 2));
    levelHeight = Math.max(1, Math.ceil(levelHeight / 2));
    level += 1;
  }
  groups['multigrid pressure/SDF/RHS'] = multigrid;

  let cflWidth = Math.max(1, Math.ceil(width / 4));
  let cflHeight = Math.max(1, Math.ceil(height / 4));
  let cfl = 0;
  while (true) {
    cfl += texture2d(cflWidth, cflHeight, 'r32float');
    if (cflWidth === 1 && cflHeight === 1) break;
    cflWidth = Math.max(1, Math.ceil(cflWidth / 4));
    cflHeight = Math.max(1, Math.ceil(cflHeight / 4));
  }
  groups['CFL reduction'] = cfl;
  return groups;
}

function printGroups(title, groups) {
  console.log(`\n${title}`);
  let total = 0;
  for (const [name, bytes] of Object.entries(groups)) {
    total += bytes;
    console.log(`- ${name.padEnd(31)} ${mib(bytes).toFixed(2)} MiB`);
  }
  console.log(`= raw texture total${' '.repeat(13)} ${mib(total).toFixed(2)} MiB`);
  return total;
}

const total2d = printGroups('Planar2D 512 × 512', planar2d());

const profiles = [
  ['Safe', 64, 64, 128, 4096, 40, 40, 80],
  ['Balanced', 80, 80, 160, 8192, 48, 48, 96],
  ['Reference', 100, 100, 200, 16384, 64, 64, 128],
  ['High', 128, 128, 256, 32768, 80, 80, 160],
];
console.log('\nVolume3D: 6 RGBA16F vectors + 3 r32float scalars (pressure/divergence) + uint32 emission accumulator + surface buffers + three RGBA8 collision fields');
for (const [name, x, y, z, maxSamples, cx, cy, cz] of profiles) {
  const volumeBytes = texture3d(x, y, z, 'rgba16float', 6) + texture3d(x, y, z, 'r32float', 3);
  const accumulatorBytes = x * y * z * 8;
  const surfaceBytes = maxSamples * 32;
  const collisionBytes = cx * cy * cz * 12;
  const workingSet = volumeBytes * 1.65 + accumulatorBytes + surfaceBytes + collisionBytes;
  console.log(
    `- ${String(name).padEnd(10)} ${x} × ${y} × ${z}: `
    + `${mib(volumeBytes).toFixed(2)} MiB volumes + `
    + `${mib(accumulatorBytes).toFixed(2)} MiB atomics + `
    + `${mib(surfaceBytes).toFixed(2)} MiB surfaces + `
    + `${mib(collisionBytes).toFixed(2)} MiB collisions ≈ `
    + `${mib(workingSet).toFixed(2)} MiB prudent`,
  );
}

if (Math.abs(mib(total2d) - 9.5405) > 0.01) {
  throw new Error('Planar2D estimate drifted; update GPU_MEMORY_BUDGET.md');
}
