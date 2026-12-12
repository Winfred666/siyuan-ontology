import json
import os
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path


def connection(workspace):
    conf = json.loads((workspace / 'conf/conf.json').read_text())
    native_workspace = Path(conf['system']['workspaceDir'])
    if native_workspace.resolve() != workspace.resolve():
        raise ValueError('The native configuration belongs to another workspace.')
    windows = sys.platform == 'win32'
    kernel = str(Path(conf['system']['appDir']) / ('kernel/SiYuan-Kernel.exe' if windows else 'kernel/SiYuan-Kernel'))
    registry = Path(conf['system']['homeDir']) / '.config/siyuan/port.json'
    for pid, port in json.loads(registry.read_text()).items():
        if windows:
            from service import powershell
            process = json.loads(powershell(f'Get-CimInstance Win32_Process -Filter "ProcessId={int(pid)}" '
                '| Select-Object ExecutablePath,CommandLine | ConvertTo-Json -Compress').stdout or 'null')
            if not process or os.path.normcase(process['ExecutablePath'] or '') != os.path.normcase(kernel):
                continue
            command = (process['CommandLine'] or '').casefold()
        else:
            command = subprocess.run(['ps', '-p', str(int(pid)), '-o', 'command='],
                                     check=False, capture_output=True, text=True).stdout
        if ((windows or kernel in command) and (str(native_workspace).casefold() if windows else str(native_workspace)) in command
                and '--workspace' in command and 0 < int(port) < 65536):
            os.environ['SIYUAN_URL'] = f'http://127.0.0.1:{int(port)}'
            os.environ['SIYUAN_TOKEN'] = conf['api']['token']
            return
    raise ValueError('Open this workspace in SiYuan before running setup.')


def bind_execution(endpoint):
    body = {'endpoint': endpoint, 'runtime': 'mac', 'cwd': str(Path.home())}
    req = urllib.request.Request(os.environ['SIYUAN_URL'] + '/plugin/private/ontology/command/config',
        data=json.dumps(body).encode(), method='PUT',
        headers={'Content-Type': 'application/json', 'Authorization': 'Token ' + os.environ['SIYUAN_TOKEN']})
    with urllib.request.urlopen(req, timeout=60) as response:
        json.load(response)


def runtime_path():
    return Path.home() / '.local/share/siyuan-cli/runtime'


def install(workspace):
    windows = sys.platform == 'win32'
    uv = shutil.which('uv') or str(Path.home() / ('.local/bin/uv.exe' if windows else '.local/bin/uv'))
    if not Path(uv).is_file():
        raise ValueError('Install uv first: https://docs.astral.sh/uv/getting-started/installation/')
    source = workspace / 'data/plugins/ontology/runtime'
    runtime = runtime_path()
    runtime.mkdir(parents=True, exist_ok=True, mode=0o700)
    shutil.rmtree(runtime / 'exec_provider', ignore_errors=True)
    shutil.copytree(source, runtime, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns('.venv', '__pycache__', 'test_*.py'))
    workspace_file = runtime / 'workspace.json'
    workspace_file.write_text(json.dumps(str(workspace)))
    workspace_file.chmod(0o600)
    subprocess.run([uv, 'sync', '--project', str(runtime), '--frozen', '--no-dev'],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    return runtime


def write_status(workspace, runtime):
    from service import service_file
    status = workspace / 'data/storage/petal/ontology/installation.json'
    status.parent.mkdir(parents=True, exist_ok=True)
    status.write_text(json.dumps({'service': service_file(runtime).is_file()}))
    status.chmod(0o600)


if __name__ == '__main__':
    from service import configure
    if sys.argv[1:] not in [['service', 'install'], ['service', 'stop']]:
        sys.exit('Use local.py service install or stop.')
    try:
        source = Path(__file__).resolve()
        marker = source.with_name('workspace.json')
        workspace = Path(json.loads(marker.read_text())) if marker.exists() else source.parents[4]
        if sys.argv[2] == 'install':
            connection(workspace)
            runtime = install(workspace)
            endpoint = configure(runtime, True)
            try:
                bind_execution(endpoint)
            except BaseException:
                configure(runtime, False)
                raise
            message = 'Execution service installed. You can close this terminal. See Setup for the stop command.'
        else:
            runtime = runtime_path()
            configure(runtime, False)
            message = 'Execution service stopped and removed from login startup.'
        write_status(workspace, runtime)
        print(message)
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit('Local setup failed. Open the workspace in SiYuan and run its installer again.')
