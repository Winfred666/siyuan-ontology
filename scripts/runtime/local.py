import json
import os
import runpy
import shlex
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
    windows = sys.platform == 'win32'
    uv = shutil.which('uv') or str(Path.home() / ('.local/bin/uv.exe' if windows else '.local/bin/uv'))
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
    launcher = cli_path()
    if cli:
        launcher.parent.mkdir(parents=True, exist_ok=True)
        command = [uv, 'run', '--project', str(runtime), '--directory', str(runtime), '--frozen', '--no-dev',
                   'python', '-X', 'utf8', '-B', '-m', 'local']
        launcher.write_bytes(('@echo off\r\nchcp 65001 >nul\r\n' + subprocess.list2cmdline(command).replace('%', '%%') + ' %*\r\n'
            if windows else '#!/bin/sh\nexec ' + shlex.join(command) + ' "$@"\n').encode('utf-8'))
        launcher.chmod(0o755)
    subprocess.run([uv, 'sync', '--project', str(runtime), '--frozen', '--no-dev'],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    write_status(workspace, runtime, launcher)
    return runtime, uv, launcher


def cli_path():
    return Path.home() / ('.local/bin/siyuan-cli.cmd' if sys.platform == 'win32' else '.local/bin/siyuan-cli')


def write_status(workspace, runtime, launcher):
    from service import service_file
    status = workspace / 'data/storage/petal/ontology/installation.json'
    status.parent.mkdir(parents=True, exist_ok=True)
    status.write_text(json.dumps({'cli': launcher.is_file() and os.access(launcher, os.X_OK),
                                  'service': service_file(runtime).is_file()}))
    status.chmod(0o600)


if __name__ == '__main__':
    try:
        source = Path(__file__).resolve()
        if sys.argv[1:2] == ['service']:
            from service import configure
            if sys.argv[2:] not in [['install'], ['stop']]:
                sys.exit('Use siyuan-cli service install or stop.')
            marker = source.with_name('workspace.json')
            workspace = Path(json.loads(marker.read_text())) if marker.exists() else source.parents[4]
            runtime = source.parent
            if sys.argv[2] == 'install':
                connection(workspace)
                runtime, _, launcher = install(workspace)
                endpoint = configure(runtime, True)
                try:
                    request('/plugin/private/ontology/command/config',
                        {'endpoint': endpoint, 'runtime': 'mac', 'cwd': str(Path.home())}, 'PUT')
                except BaseException:
                    configure(runtime, False)
                    raise
                command = "& '" + str(launcher).replace("'", "''") + "'" if sys.platform == 'win32' else shlex.quote(str(launcher))
                message = 'Execution service installed. You can close this terminal. Stop: ' + command + ' service stop'
            else:
                configure(runtime, False)
                message = 'Execution service stopped and removed from login startup.'
            write_status(workspace, runtime, cli_path())
            print(message)
            sys.exit(0)
        if not any(arg in sys.argv for arg in ['--help', '--version']):
            connection(Path(json.loads(source.with_name('workspace.json').read_text())))
        if '--help' in sys.argv:
            print('Persistent execution: siyuan-cli service install | service stop\n')
        runpy.run_module('cli', run_name='__main__')
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit('Local setup failed. Open the workspace in SiYuan and run its installer again.')
