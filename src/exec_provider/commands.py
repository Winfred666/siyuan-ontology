"""Explicit local, SSH and Salt command execution."""
import json
import os
import shlex
import shutil
import signal
import subprocess
import tempfile
import time

from .runtime_routes import runtime_routes

LIMIT = 2 * 1024 * 1024
COMMAND_TIMEOUT = 60


class TransportUnavailable(Exception):
    pass


def resolve(data):
    validate(data)
    routes = runtime_routes(os.environ.get('ONTOLOGY_RUNTIME_ROUTES'))

    runtime = data.get('runtime', '')
    if runtime and runtime not in routes:
        raise ValueError(f'unknown runtime: {runtime}')
    target, cwd, argv = routes[runtime] if runtime else 'local', data.get('cwd'), data['argv']
    if target == 'local':
        return cwd, argv, None
    transport, host = target.split(':', 1)
    # Salt buffers output and cannot cancel a remote job on fetch disconnect.
    # Do not pretend its JSON return is a live command stream.
    if data.get('stream') and transport != 'ssh':
        raise TransportUnavailable(f'{transport} does not support streaming')
    executable = {'ssh': 'ssh', 'salt-master': 'salt', 'salt-ssh': 'salt-ssh'}[transport]
    binary = shutil.which(executable)
    if not binary:
        raise TransportUnavailable(f'{transport} transport unavailable: {executable} is not installed')
    if transport == 'ssh':
        command = ('cd ' + shlex.quote(cwd) + ' && ' if cwd is not None else '') + 'exec ' + shlex.join(argv)
        return None, [binary, '-T', '-oBatchMode=yes', '--', host, command], None
    # Quote stdin for Salt's YAML argument parser, including its special '#' handling.
    return None, [binary, '--out=json', '--static', '--no-color', '--no-parse=cwd',
                  *(['--timeout=60'] if transport == 'salt-master' else []), '-L', host, 'cmd.run_all',
                  'cmd=' + json.dumps(argv, ensure_ascii=False),
                  *(['cwd=' + cwd] if cwd is not None else []),
                  'stdin=' + json.dumps(data.get('stdin', ''), ensure_ascii=False).replace('#', r'\u0023'),
                  'stdin_raw_newlines=True',
                  'python_shell=False', 'rstrip=False', 'runas=winfred', 'timeout=60'], host


def salt_result(result, host):
    try:
        value = json.loads(result['stdout'])[host]
        if (not isinstance(value, dict) or type(value.get('retcode')) is not int
                or not isinstance(value.get('stdout'), str) or not isinstance(value.get('stderr'), str)):
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        raise TransportUnavailable('Salt transport returned no command result for ' + host) from None
    if any(len(value[name].encode()) > LIMIT for name in ('stdout', 'stderr')):
        raise ValueError('command output exceeds 2 MiB')
    return {'exit_code': value['retcode'], 'stdout': value['stdout'], 'stderr': value['stderr']}


def validate(data):
    if not isinstance(data.get('runtime', ''), str):
        raise TypeError('expected runtime')
    if (set(data) - {'runtime', 'cwd', 'argv', 'stdin', 'stream'}
            or ('cwd' in data and (not isinstance(data['cwd'], str)
                                  or '\0' in data['cwd'] or not os.path.isabs(data['cwd'])))
            or not isinstance(data.get('argv'), list)
            or not data['argv'] or not all(isinstance(arg, str) and '\0' not in arg for arg in data['argv'])
            or not isinstance(data.get('stdin', ''), str)
            or not isinstance(data.get('stream', False), bool)):
        raise ValueError('expected argv and optional runtime, absolute cwd, stdin and stream')


def execute(data):
    cwd, argv, salt_host = resolve(data)
    env = {key: value for key, value in os.environ.items() if key not in {'OKF_TOKEN', 'OKF_DB_PATH'}}
    with (tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr,
          subprocess.Popen(argv, cwd=cwd, stdin=subprocess.PIPE, stdout=stdout,
                           stderr=stderr, env=env, start_new_session=True) as process):
        try:
            process.communicate(b'' if salt_host else data.get('stdin', '').encode(), timeout=COMMAND_TIMEOUT)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()
            raise
        stdout.seek(0); stderr.seek(0)
        # Salt wraps both streams in JSON (up to six bytes per escaped byte).
        output_limit = 12 * LIMIT + 4096 if salt_host else LIMIT
        out, err = stdout.read(output_limit + 1), stderr.read(LIMIT + 1)
        if len(out) > output_limit or len(err) > LIMIT:
            raise ValueError('command output exceeds 2 MiB')
        result = {'exit_code': process.returncode, 'stdout': out.decode('utf-8', 'replace'), 'stderr': err.decode('utf-8', 'replace')}
        return salt_result(result, salt_host) if salt_host else result


def stop(process):
    # The leader may have exited while descendants still hold its pipes.
    try:
        os.killpg(process.pid, signal.SIGTERM)
        time.sleep(0.2)
        process.poll()  # Reap a dead leader before macOS signals its otherwise empty group.
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    finally:
        process.wait()
