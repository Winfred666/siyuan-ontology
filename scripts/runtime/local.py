import json
import shutil
import subprocess
import sys
from pathlib import Path


def check_workspace(workspace):
    conf = json.loads((workspace / 'conf/conf.json').read_text())
    native_workspace = Path(conf['system']['workspaceDir'])
    if native_workspace.resolve() != workspace.resolve():
        raise ValueError('The native configuration belongs to another workspace.')


def runtime_path():
    return Path.home() / '.local/share/siyuan-cli/runtime'


def install(workspace):
    check_workspace(workspace)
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
            runtime = install(workspace)
            endpoint = configure(runtime, True)
            message = f'Execution service installed at {endpoint}. You can close this terminal. See Setup for the stop command.'
        else:
            runtime = runtime_path()
            configure(runtime, False)
            message = 'Execution service stopped and removed from login startup.'
        write_status(workspace, runtime)
        print(message)
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit('Local setup failed. Check the workspace and try again.')
