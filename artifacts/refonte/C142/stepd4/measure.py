import json, pathlib, subprocess, os, hashlib, time, socket
p=pathlib.Path(__file__).parent
records=[json.loads(line) for line in (p/'build.jsonl').read_text().splitlines()]
cmd=['rustc','--edition=2024','--test',str(p/'fields142.rs'),'-o',str(p/'fields142')]
for name in ['flame_core','pollster','wgpu']:
    path=next(f for r in records if r.get('target',{}).get('name')==name for f in r['filenames'] if f.endswith('.rlib'))
    cmd+=['--extern',name+'='+path,'-L','dependency='+str(pathlib.Path(path).parent)]
subprocess.run(cmd,check=True)
with socket.socket() as lock:
    while True:
        try:
            lock.bind(('127.0.0.1',47391))
            break
        except OSError:
            time.sleep(2)
    lock.listen()
    subprocess.run([p/'fields142','--ignored'],env=dict(os.environ,FIELD_DIR=str(p/'fields'),FLAME_GPU_LOCK_HELD='1'),check=True)
result={k:dict(reference=v['reference'],actual=hashlib.sha256((p/'fields'/k).read_bytes()).hexdigest()) for k,v in json.loads((p/'reference.json').read_text()).items()}
(p/'fields.json').write_text(json.dumps(result,indent=2))
assert len(result)==18 and all(v['reference']==v['actual'] for v in result.values())
