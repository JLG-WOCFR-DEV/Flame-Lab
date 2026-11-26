/** Live invocation guard, outside this benchmark's dispatch/viewport domain.
 * Unlike an unused constant or x + 0, the guard changes the shader's semantics
 * for legal invocations outside the measured scene, so it cannot be folded away.
 * Compute: x < 524288. Vertex: index < 1000000. Fragment: x < 1280.
 */
export function injectNonce(source, nonce) {
  if (!Number.isInteger(nonce) || nonce < 0 || nonce > 2000000) throw new Error('Invalid S1 nonce');
  const changes = [], stages = [];
  const entry = /@(compute|vertex|fragment)\b[\s\S]*?\bfn\s+(\w+)\s*\(/g;
  let match;
  while ((match = entry.exec(source))) {
    const stage = match[1], name = match[2], open = entry.lastIndex - 1;
    let depth = 1, close = open + 1;
    for (; depth && close < source.length; close++) {
      if (source[close] === '(') depth++;
      if (source[close] === ')') depth--;
    }
    close--;
    const body = source.indexOf('{', close), signature = source.slice(close + 1, body);
    const args = source.slice(open + 1, close);
    const builtin = stage === 'compute' ? 'global_invocation_id' : stage === 'vertex' ? 'vertex_index' : 'position';
    const existing = new RegExp(`@builtin\\(\\s*${builtin}\\s*\\)\\s*(\\w+)\\s*:`).exec(args);
    const variable = existing?.[1] ?? `s1_nonce_${stage}`;
    if (!existing) {
      const type = stage === 'compute' ? 'vec3<u32>' : stage === 'vertex' ? 'u32' : 'vec4<f32>';
      changes.push([close, `${args.trim() && !args.trim().endsWith(',') ? ',' : ''} @builtin(${builtin}) ${variable}: ${type}`]);
    }
    const value = stage === 'fragment' ? 16777216 + nonce : 1000000 + nonce;
    const input = stage === 'fragment' ? `(u32(${variable}.x) * 8192u + u32(${variable}.y))` : stage === 'compute' ? `${variable}.x` : variable;
    const type = signature.replace(/->/, '').replace(/@\w+\([^)]*\)/g, '').trim();
    let end = body + 1; depth = 1;
    for (; depth && end < source.length; end++) {
      if (source[end] === '{') depth++;
      if (source[end] === '}') depth--;
    }
    let result;
    if (stage === 'compute') {
      // A bare return beyond the existing grid bound is redundant and can be
      // optimized away. Store into an ALREADY USED output before returning:
      // observable for that invocation, unreachable in the benchmark dispatch.
      const output = /textureStore\(\s*(\w+)/.exec(source.slice(body + 1, end))?.[1];
      if (!output) throw new Error(`No direct storage output in ${name}`);
      const declaration = new RegExp(`var\\s+${output}\\s*:\\s*texture_storage_3d\\s*<\\s*(rgba16float|r32float)\\s*,\\s*write\\s*>`).test(source);
      if (!declaration) throw new Error(`Unsupported storage output ${output}`);
      result = `textureStore(${output}, vec3<i32>(0), vec4<f32>(0.125)); return;`;
    } else result = `var s1_nonce_zero: ${type}; return s1_nonce_zero;`;
    const guard = `\n  if (${input} == ${value}u) { ${result} }\n`;
    // Fragment derivatives run before the guard; preserve derivative uniformity.
    const at = stage === 'fragment' ? source.lastIndexOf('return', end - 1) : body + 1;
    if (at <= body && stage === 'fragment') throw new Error(`Missing return in ${name}`);
    changes.push([at, guard]); stages.push({stage, name, builtin, value});
    entry.lastIndex = end;
  }
  if (!stages.length) throw new Error('Shader without a recognized entry point');
  let code = source;
  for (const [at, inserted] of changes.sort((a,b) => b[0]-a[0])) code = code.slice(0,at)+inserted+code.slice(at);
  return {code, stages};
}
