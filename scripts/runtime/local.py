import json
import os
import re
import runpy
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path


def connection(workspace):
    conf = json.loads((workspace / 'conf/conf.json').read_text())
    kernel = str(Path(conf['system']['appDir']) / 'kernel/SiYuan-Kernel')
    registry = Path(conf['system']['homeDir']) / '.config/siyuan/port.json'
    for pid, port in json.loads(registry.read_text()).items():
        command = subprocess.run(['ps', '-p', str(int(pid)), '-o', 'command='],
                                 check=False, capture_output=True, text=True).stdout
        if (kernel in command and str(workspace) in command
                and '--workspace' in command and 0 < int(port) < 65536):
            os.environ['SIYUAN_URL'] = f'http://127.0.0.1:{int(port)}'
            os.environ['SIYUAN_TOKEN'] = conf['api']['token']
            return
    raise ValueError('Open this workspace in SiYuan before running setup or the CLI.')


def request(path, body, method='POST'):
    req = urllib.request.Request(os.environ['SIYUAN_URL'] + path,
        data=json.dumps(body).encode(), method=method,
        headers={'Content-Type': 'application/json', 'Authorization': 'Token ' + os.environ['SIYUAN_TOKEN']})
    with urllib.request.urlopen(req, timeout=60) as response:
        reply = json.load(response)
    if path.startswith('/api/'):
        if reply.get('code') != 0:
            raise ValueError('Native setup request failed.')
        return reply.get('data')
    return reply


def install(workspace, cli=True):
    uv = shutil.which('uv') or str(Path.home() / '.local/bin/uv')
    if not Path(uv).is_file():
        raise ValueError('Install uv first: https://docs.astral.sh/uv/getting-started/installation/')
    source = workspace / 'data/plugins/ontology/runtime'
    runtime = Path.home() / '.local/share/siyuan-cli/runtime'
    runtime.mkdir(parents=True, exist_ok=True, mode=0o700)
    shutil.rmtree(runtime / 'cli', ignore_errors=True)
    shutil.rmtree(runtime / 'exec_provider', ignore_errors=True)
    shutil.copytree(source, runtime, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns('.venv', '__pycache__', 'test_*.py'))
    workspace_file = runtime / 'workspace.json'
    workspace_file.write_text(json.dumps(str(workspace)))
    workspace_file.chmod(0o600)
    launcher = Path.home() / '.local/bin/siyuan-cli'
    if cli:
        launcher.parent.mkdir(parents=True, exist_ok=True)
        launcher.write_text('#!/bin/sh\nexec ' + shlex.quote(uv) + ' run --project ' + shlex.quote(str(runtime))
            + ' --directory ' + shlex.quote(str(runtime)) + ' --frozen --no-dev python -B -m local "$@"\n')
        launcher.chmod(0o755)
    subprocess.run([uv, 'sync', '--project', str(runtime), '--frozen', '--no-dev'],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    status = workspace / 'data/storage/petal/ontology/installation.json'
    status.parent.mkdir(parents=True, exist_ok=True)
    status.write_text(json.dumps({'cli': launcher.is_file() and os.access(launcher, os.X_OK),
                                  'exec': (runtime / 'exec_provider/command_runtime.py').is_file()}))
    status.chmod(0o600)
    return runtime, uv, launcher


def serve(workspace):
    connection(workspace)
    runtime, uv, _ = install(workspace, cli=False)
    env = {key: value for key, value in os.environ.items() if key not in {'SIYUAN_TOKEN', 'SIYUAN_URL'}}
    env.setdefault('ONTOLOGY_RUNTIME_ROUTES', json.dumps({'mac': 'local', 'aliyun': 'ssh:aliyun', 'pop-os': 'ssh:pop-os'}))
    with tempfile.TemporaryFile(mode='w+') as log:
        process = subprocess.Popen([uv, 'run', '--project', str(runtime), '--directory', str(runtime),
            '--frozen', '--no-dev', 'python', '-B', '-m', 'uvicorn', 'exec_provider.command_runtime:app',
            '--host', '127.0.0.1', '--port', '0'], env=env, stdout=log, stderr=log)
        try:
            for _ in range(600):
                if process.poll() is not None:
                    raise ValueError('Execution engine could not start.')
                log.seek(0)
                match = re.search(r'Uvicorn running on (http://127\.0\.0\.1:[0-9]+)', log.read())
                if match:
                    request('/plugin/private/ontology/command/config',
                        {'endpoint': match[1] + '/exec', 'runtime': 'mac', 'cwd': str(Path.home())}, 'PUT')
                    print('Execution ready. Keep this terminal open. Press Ctrl+C to stop.', flush=True)
                    process.wait()
                    return
                time.sleep(.1)
            raise ValueError('Execution engine startup timed out.')
        finally:
            process.terminate()
            process.wait()


if __name__ == '__main__':
    try:
        source = Path(__file__).resolve()
        if not any(arg in sys.argv for arg in ['--help', '--version']):
            connection(Path(json.loads(source.with_name('workspace.json').read_text())))
        runpy.run_module('cli', run_name='__main__')
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit('Local setup failed. Open the workspace in SiYuan and check Python 3 and uv are installed.')
