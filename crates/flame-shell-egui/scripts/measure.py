#!/usr/bin/env python3
"""Bounded C39 native campaign; only children created here are terminated.
Usage: python3 .../measure.py egui|gpui LABEL [STEPS]
Build first; never compile concurrently with a retained measurement.
"""
import hashlib, json, os, pathlib, subprocess, sys, time
ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / 'artifacts/refonte/C39'
shell, label = sys.argv[1:3]
assert shell in ('egui','gpui') and label.replace('-','').isalnum()
steps = int(sys.argv[3]) if len(sys.argv)>3 else 256
binary = OUT / 'target/release' / f'flame-shell-{shell}'
if os.environ.get('C39_BUNDLE') == '1':
    binary = OUT/'apps'/f'Flame C39 {shell}.app'/'Contents/MacOS'/f'flame-shell-{shell}'
report = OUT / f'{label}.json'
external_io = os.environ.get('C39_EXTERNAL_IO', '1') == '1'
env = dict(os.environ, C39_REPORT=str(report), C39_STEPS=str(steps))
samples, child, inputs, capture = [], None, None, None
previous_report_stamp = report.stat().st_mtime_ns if report.exists() else None
load_before = os.getloadavg()
began = time.monotonic()
try:
    with (OUT/f'{label}.log').open('w') as log:
        child = subprocess.Popen([str(binary)],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
        (OUT/f'{label}.pid').write_text(str(child.pid)+'\n')
        while child.poll() is None and time.monotonic()-began < (120 if env.get('C39_WAIT_FOR_INPUT')=='1' else 55) + max(0,min(60,float(env.get('C39_WARMUP','5')))-5):
            elapsed = time.monotonic()-began
            ps = subprocess.run(['ps','-o','rss=','-p',str(child.pid)],capture_output=True,text=True)
            if ps.stdout.strip(): samples.append({'elapsed_s':elapsed,'rss_bytes':int(ps.stdout.strip())*1024})
            if not external_io and elapsed>=6 and inputs is None:
                inputs = subprocess.Popen([str(OUT/'interact'),str(child.pid),'28'],stdout=log,stderr=subprocess.STDOUT)
            # A single explicit screenshot during the run is recorded as potential disturbance.
            if not external_io and elapsed>=15 and capture is None:
                helper=pathlib.Path.home()/'.codex/skills/screenshot/scripts/take_screenshot.py'
                capture = subprocess.Popen(['python3',str(helper),'--app',f'flame-shell-{shell}',
                    '--path',str(OUT/f'{label}.png')],stdout=log,stderr=subprocess.STDOUT)
            time.sleep(1)
        if child.poll() is None:
            child.terminate(); child.wait(timeout=8)
            raise RuntimeError('C39 timeout: report must not be treated as complete')
        if child.returncode: raise RuntimeError(f'C39 child exited {child.returncode}; see log')
        if not report.exists() or report.stat().st_mtime_ns == previous_report_stamp:
            raise RuntimeError('C39 completed without a fresh report')
        result=json.loads(report.read_text())
        result['rss']={'samples':samples,'max_bytes':max((s['rss_bytes'] for s in samples),default=None)}
        result['release_binary_bytes']=binary.stat().st_size
        result['release_binary_sha256']=hashlib.sha256(binary.read_bytes()).hexdigest()
        result['awaited_initial_input']=env.get('C39_WAIT_FOR_INPUT')=='1'
        result['script']='External computer-use automation; see action log' if external_io else 'interact.swift: targeted CGEvent.postToPid; 28 s after ~6 s'
        result['capture_requested_after_s']=None if external_io else 15
        result['input_script_exit_code']=inputs.poll() if inputs else None
        result['capture_exit_code']=capture.poll() if capture else None
        result['runner_wall_seconds']=time.monotonic()-began
        result['system_load_average']={'before':load_before,'after':os.getloadavg()}
        result['measurement_scope']='Shared Mac; frame-start intervals, not compositor presentation timestamps'
        report.write_text(json.dumps(result,indent=2)+'\n')
        print(json.dumps({k:result[k] for k in ('shell','frame_interval_ms','gpu_viewport_ms','handler_to_frame_start_ms','input_events','release_binary_bytes')}))
finally:
    for p in (inputs,capture,child):
        if p and p.poll() is None:
            p.terminate()
            try: p.wait(timeout=8)
            except subprocess.TimeoutExpired: p.kill(); p.wait()
