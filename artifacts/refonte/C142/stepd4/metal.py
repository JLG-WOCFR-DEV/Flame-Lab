import os
import pathlib
import socket
import subprocess
import time

root = pathlib.Path(__file__).resolve().parent
env = dict(os.environ, FLAME_GPU_LOCK_HELD="1")
for case in ("C136", "C137", "C140", "C142c"):
    env[f"FLAME_{case.upper()}_OUTPUT"] = str(root / case)
env["FLAME_C142D4_CAPTURE"] = str(root)
commands = {
    "cout": ["--lib", "cout_gpu_basique_et_fluide", "--", "--ignored"],
    "native_solver": ["--test", "native_solver", "--", "--include-ignored"],
    "native_look": ["--test", "native_look", "--", "--include-ignored"],
    "embers": ["--test", "embers", "--", "--include-ignored"],
    "detail_metal": ["--lib", "detail_metal", "--", "--ignored"],
}
with socket.socket() as lock:
    while True:
        try:
            lock.bind(("127.0.0.1", 47391))
            lock.listen()
            break
        except OSError:
            time.sleep(2)
    for name, args in commands.items():
        with (root / f"{name}-final.log").open("w") as log:
            result = subprocess.run(
                ["cargo", "test", "-p", "flame-core", *args, "--test-threads=1", "--nocapture"],
                stdout=log, stderr=subprocess.STDOUT, env=env,
            )
        print(name, result.returncode, flush=True)
