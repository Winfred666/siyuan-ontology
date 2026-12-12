"""Explicit local, SSH and Salt command execution."""
import json
import os
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time

from .runtime_routes import runtime_routes

LIMIT = 2 * 1024 * 1024
COMMAND_TIMEOUT = 60


class TransportUnavailable(Exception):
    pass


def resolve(data, elevation=None):
    validate(data, elevation)
    routes = runtime_routes(os.environ.get('ONTOLOGY_RUNTIME_ROUTES'))

    runtime = data.get('runtime', '')
    if runtime and runtime not in routes:
        raise ValueError(f'unknown runtime: {runtime}')
    target = routes[runtime] if runtime else 'local'
    cwd = data.get('cwd')
    argv = elevation.wrap(target, data) if elevation else data['argv']
    if target == 'local':
        return cwd, argv, None
    transport, host = target.split(':', 1)
    # Salt buffers output and cannot cancel a remote job on fetch disconnect.
    # Do not pretend its JSON return is a live command stream.
    if (elevation or data.get('stream')) and transport != 'ssh':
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


def validate(data, elevation):
    if not isinstance(data.get('runtime', ''), str):
        raise TypeError('expected runtime')
    operation = 'writeFile' if elevation and 'writeFile' in data else 'argv'
    if operation == 'writeFile':
        path = data['writeFile']
        if (not isinstance(path, str) or '\0' in path or not path.startswith('/')
                or 'stdin' not in data):
            raise ValueError('expected absolute writeFile path and stdin, without argv')
    elif (not isinstance(data.get('argv'), list) or not data['argv']
          or not all(isinstance(arg, str) and '\0' not in arg for arg in data['argv'])):
        raise ValueError('expected argv')
    if (set(data) - {'runtime', 'cwd', operation, 'stdin', 'stream'}
            or ('cwd' in data and (not isinstance(data['cwd'], str)
                                  or '\0' in data['cwd'] or not os.path.isabs(data['cwd'])))
            or not isinstance(data.get('stdin', ''), str)
            or not isinstance(data.get('stream', False), bool)):
        raise ValueError('expected argv and optional runtime, absolute cwd, stdin and stream')


def execute(data):
    cwd, argv, salt_host = resolve(data)
    with (tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr,
          spawn(argv, cwd=cwd, stdout=stdout, stderr=stderr) as process):
        try:
            process.communicate(b'' if salt_host else data.get('stdin', '').encode(), timeout=COMMAND_TIMEOUT)
        except subprocess.TimeoutExpired:
            stop(process)
            raise
        finally:
            if os.name == 'nt':
                stop(process)
        stdout.seek(0); stderr.seek(0)
        # Salt wraps both streams in JSON (up to six bytes per escaped byte).
        output_limit = 12 * LIMIT + 4096 if salt_host else LIMIT
        out, err = stdout.read(output_limit + 1), stderr.read(LIMIT + 1)
        if len(out) > output_limit or len(err) > LIMIT:
            raise ValueError('command output exceeds 2 MiB')
        result = {'exit_code': process.returncode, 'stdout': out.decode('utf-8', 'replace'), 'stderr': err.decode('utf-8', 'replace')}
        return salt_result(result, salt_host) if salt_host else result


def spawn(argv, *, elevated=False, **options):
    options.update(stdin=subprocess.PIPE,
        env={key: value for key, value in os.environ.items() if key not in {'OKF_TOKEN', 'OKF_DB_PATH'}})
    if elevated:
        options['env']['SSH_ASKPASS_REQUIRE'] = 'never'
    if os.name != 'nt':
        return subprocess.Popen(argv, start_new_session=True, **options)
    import ctypes as c
    class BasicLimits(c.Structure):
        _fields_ = [('ProcessTime', c.c_int64), ('JobTime', c.c_int64), ('LimitFlags', c.c_uint32),
                    ('MinimumWorkingSet', c.c_size_t), ('MaximumWorkingSet', c.c_size_t),
                    ('ActiveProcesses', c.c_uint32), ('Affinity', c.c_size_t),
                    ('PriorityClass', c.c_uint32), ('SchedulingClass', c.c_uint32)]
    class ExtendedLimits(c.Structure):
        _fields_ = [('Basic', BasicLimits), ('IoCounters', c.c_uint64 * 6),
                    ('ProcessMemory', c.c_size_t), ('JobMemory', c.c_size_t),
                    ('PeakProcessMemory', c.c_size_t), ('PeakJobMemory', c.c_size_t)]
    kernel = c.WinDLL('kernel32', use_last_error=True)
    for name, args, result in [
        ('CreateJobObjectW', [c.c_void_p, c.c_wchar_p], c.c_void_p),
        ('SetInformationJobObject', [c.c_void_p, c.c_int, c.c_void_p, c.c_uint32], c.c_int),
        ('AssignProcessToJobObject', [c.c_void_p, c.c_void_p], c.c_int),
        ('CloseHandle', [c.c_void_p], c.c_int),
    ]:
        function = getattr(kernel, name)
        function.argtypes, function.restype = args, result
    job = kernel.CreateJobObjectW(None, None)
    if not job:
        raise c.WinError(c.get_last_error())
    process = None
    try:
        limits = ExtendedLimits()
        limits.Basic.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not kernel.SetInformationJobObject(job, 9, c.byref(limits), c.sizeof(limits)):
            raise c.WinError(c.get_last_error())
        # A one-byte gate prevents user code spawning descendants before job assignment.
        gate = 'import os,subprocess,sys; sys.exit(subprocess.call(sys.argv[1:]) if os.read(0,1)==b"\\0" else 1)'
        process = subprocess.Popen([sys.executable, '-c', gate, *argv], creationflags=0x08000000, **options)
        if not kernel.AssignProcessToJobObject(job, int(process._handle)):
            raise c.WinError(c.get_last_error())
        process.execution_job = (kernel, job)
        process.stdin.write(b'\0')
        process.stdin.flush()
        return process
    except BaseException:
        if process is not None:
            process.kill()
            process.wait()
        kernel.CloseHandle(job)
        raise


def stop(process):
    # The leader may have exited while descendants still hold its pipes.
    try:
        if os.name == 'nt':
            job = getattr(process, 'execution_job', None)
            if job:
                process.execution_job = None
                job[0].CloseHandle(job[1])
        else:
            process.poll()
            os.killpg(process.pid, signal.SIGTERM)
            time.sleep(0.2)
            process.poll()  # Reap a dead leader before macOS signals its otherwise empty group.
            os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    finally:
        process.wait()
