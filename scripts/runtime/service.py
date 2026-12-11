import json
import os
import plistlib
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path


def service_file(runtime):
    name = 'cc.siyuan.ontology-exec.' + uuid.uuid5(uuid.NAMESPACE_URL, str(runtime)).hex
    if sys.platform == 'darwin':
        return Path.home() / 'Library/LaunchAgents' / (name + '.plist')
    if sys.platform == 'linux':
        return Path.home() / '.config/systemd/user' / (name + '.service')
    if sys.platform == 'win32':
        return runtime / (name + '.ps1')
    raise ValueError('Execution services require macOS, Linux or Windows.')


def ps_quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def powershell(script):
    return subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new(); " + script],
        check=True, capture_output=True, text=True, encoding='utf-8')


def configure(runtime, start):
    path = service_file(runtime)
    label = path.stem
    domain = f'gui/{os.getuid()}' if sys.platform == 'darwin' else ''
    windows = sys.platform == 'win32'
    if sys.platform == 'linux':
        os.environ.setdefault('XDG_RUNTIME_DIR', f'/run/user/{os.getuid()}')
    if path.exists():
        if windows:
            powershell(f"$task=Get-ScheduledTask -TaskName {ps_quote(label)} -ErrorAction SilentlyContinue; "
                "if ($task) { $task | Disable-ScheduledTask | Out-Null; $task | Stop-ScheduledTask; "
                "$task | Unregister-ScheduledTask -Confirm:$false }")
        else:
            stop = ['launchctl', 'bootout', domain + '/' + label] if domain else ['systemctl', '--user', 'disable', '--now', path.name]
            subprocess.run(stop, check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if domain:
            for _ in range(200):
                if subprocess.run(['launchctl', 'print', domain + '/' + label],
                                  check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
                    break
                time.sleep(.1)
            else:
                raise ValueError('Execution service could not stop.')
        path.unlink()
    if not start:
        if sys.platform == 'linux':
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
        return
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    binary = runtime / ('.venv/Scripts/python.exe' if windows else '.venv/bin/python')
    argv = [str(binary), '-B', '-m', 'uvicorn', 'exec_provider.command_runtime:app',
            '--app-dir', str(runtime), '--host', '127.0.0.1', '--port', str(port), '--no-access-log']
    environment = {'HOME': str(Path.home()), 'PATH': str(binary.parent) + (';' if windows else ':') + os.environ['PATH'], 'PYTHONUTF8': '1',
                   'ONTOLOGY_RUNTIME_ROUTES': os.environ.get('ONTOLOGY_RUNTIME_ROUTES', json.dumps({'mac': 'local', 'aliyun': 'ssh:aliyun', 'pop-os': 'ssh:pop-os'}))}
    path.parent.mkdir(parents=True, exist_ok=True)
    if windows:
        path.write_text("$ErrorActionPreference='Stop'\n"
            + ''.join('$env:' + key + '=' + ps_quote(value) + '\n' for key, value in environment.items())
            + "Remove-Item Env:SIYUAN_URL,Env:SIYUAN_TOKEN -ErrorAction SilentlyContinue\n"
            + '& ' + ' '.join(map(ps_quote, argv)) + '\nexit $LASTEXITCODE\n', encoding='utf-8-sig')
    elif domain:
        log = runtime / 'execution.log'
        log.touch(mode=0o600, exist_ok=True)
        path.write_bytes(plistlib.dumps({'Label': label, 'ProgramArguments': argv,
            'EnvironmentVariables': environment, 'RunAtLoad': True, 'KeepAlive': True,
            'StandardOutPath': str(log), 'StandardErrorPath': str(log)}))
    else:
        def quote(value):
            return json.dumps(value).replace('%', '%%')
        path.write_text('[Unit]\nDescription=Ontology execution\n[Service]\n'
            + 'ExecStart=' + ' '.join(map(quote, argv))
            + '\n' + ''.join('Environment=' + quote(key + '=' + value) + '\n' for key, value in environment.items())
            + 'UnsetEnvironment=SIYUAN_URL SIYUAN_TOKEN\nRestart=always\nRestartSec=2\n[Install]\nWantedBy=default.target\n')
    path.chmod(0o600)
    try:
        if windows:
            powershell("$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name; "
                + "$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "
                + ps_quote('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File '
                           + subprocess.list2cmdline([str(path)]))
                + "; $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user; "
                "$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited; "
                "$settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries "
                "-ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 255 -RestartInterval (New-TimeSpan -Minutes 1); "
                + f"Register-ScheduledTask -TaskName {ps_quote(label)} -Action $action -Trigger $trigger "
                "-Principal $principal -Settings $settings -Force | Out-Null; "
                + f"Start-ScheduledTask -TaskName {ps_quote(label)}")
        elif domain:
            subprocess.run(['launchctl', 'bootstrap', domain, str(path)], check=True)
        else:
            subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
            subprocess.run(['systemctl', '--user', 'enable', '--now', path.name], check=True)
        endpoint = f'http://127.0.0.1:{port}/exec'
        for _ in range(100):
            try:
                request = urllib.request.Request(endpoint, data=json.dumps({'argv': [str(binary), '-c', 'pass']}).encode(),
                    headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(request, timeout=1) as response:
                    if json.load(response)['exit_code'] == 0:
                        return endpoint
            except (OSError, urllib.error.URLError):
                time.sleep(.1)
        raise ValueError('Execution service did not become ready.')
    except BaseException:
        configure(runtime, False)
        raise
