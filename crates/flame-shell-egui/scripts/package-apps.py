#!/usr/bin/env python3
"""Local .app wrappers for native UI automation; no system installation."""
import pathlib, plistlib, shutil
root = pathlib.Path(__file__).resolve().parents[3]
out = root / 'artifacts/refonte/C39'
for shell in ('egui', 'gpui'):
    name = f'Flame C39 {shell}'
    app = out / 'apps' / f'{name}.app' / 'Contents'
    (app/'MacOS').mkdir(parents=True, exist_ok=True)
    executable = f'flame-shell-{shell}'
    shutil.copy2(out/'target/release'/executable, app/'MacOS'/executable)
    with (app/'Info.plist').open('wb') as f:
        plistlib.dump({'CFBundleIdentifier':f'dev.flame-lab.c39.{shell}',
            'CFBundleName':name, 'CFBundleDisplayName':name,
            'CFBundleExecutable':executable, 'CFBundlePackageType':'APPL',
            'CFBundleVersion':'1', 'NSHighResolutionCapable':True}, f)
    print(app.parent)
