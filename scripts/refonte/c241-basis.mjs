// C241: the Basis transcoder of the pinned three, without code made from strings. A page under a strict content
// security policy refuses `new Function`; embind (the glue of that file) builds its callers with it. The two places
// become plain closures, as emscripten writes them with DYNAMIC_EXECUTION=0. The .wasm file is untouched.
// Usage: node scripts/refonte/c241-basis.mjs   (rewrites public/basis/ from node_modules/three)
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url), from = new URL('node_modules/three/examples/jsm/libs/basis/', root), to = new URL('public/basis/', root);
const NOTE = '/* basis_transcoder (BinomialLLC/basis_universal, Apache-2.0), modified by Flame Lab: embind callers without new Function (scripts/refonte/c241-basis.mjs). */\n';

function between(source, start, end, replacement) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  if (i < 0 || j < 0 || source.indexOf(start, i + 1) >= 0) throw new Error(`Transcodeur Basis inattendu : ${start}`);
  return source.slice(0, i) + replacement + source.slice(j);
}

export function withoutEval(source) {
  let s = between(source, 'let[args,invokerFnBody]=createJsInvoker(', 'return createNamedFunction(humanName,invokerFn)}',
    'var invokerFn=function(...args){var destructors=needsDestructorStack?[]:null,wired=[],thisWired;'
    + 'if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);wired.push(thisWired)}'
    + 'for(var i=2;i<argCount;++i){wired.push(argTypes[i].toWireType(destructors,args[i-2]))}'
    + 'var rv=cppInvokerFunc(cppTargetFunc,...wired);'
    + 'if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argCount;++i){'
    + 'if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(wired[isClassMethodFunc?i-1:i-2])}}}'
    + 'if(returns){return argTypes[0].fromWireType(rv)}};');
  s = between(s, 'var functionBody=`return function (obj, func, destructorsRef, args) {', 'var functionName=`methodCaller<(',
    'var invokerFunction=function(obj,func,destructorsRef,args){var offset=0,values=[];'
    + 'for(var i=0;i<argCount;++i){values.push(types[i].readValueFromPointer(args+offset));offset+=types[i]["argPackAdvance"]}'
    + 'var rv=kind===1?reflectConstruct(func,values):kind===0?func.call(obj,...values):func.call(...values);'
    + 'if(!retType.isVoid){return emval_returnValue(retType,destructorsRef,rv)}};');
  s = between(s, 'function newFunc(constructor,argumentList)', 'function craftInvokerFunction(', '');
  return NOTE + s;
}

export const transcoder = () => withoutEval(readFileSync(new URL('basis_transcoder.js', from), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('basis_transcoder.js', to), transcoder());
  copyFileSync(new URL('basis_transcoder.wasm', from), new URL('basis_transcoder.wasm', to));
  console.log('public/basis/ réécrit sans code construit depuis du texte.');
}
