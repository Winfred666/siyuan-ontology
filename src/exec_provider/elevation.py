import os
import secrets
import shlex
import threading
import time

from starlette.exceptions import HTTPException

AUTH_TIMEOUT = 60
_pending = {}
_lock = threading.Lock()


class Elevation:
    def __init__(self):
        self.prompt = secrets.token_hex(16)
        self.ok = secrets.token_hex(16)
        self.buffer = ''
        self.challenge = None
        self.authorized = False
        self.cancelled = False
        self.deadline = time.monotonic() + AUTH_TIMEOUT

    def wrap(self, target, data):
        self.target = target
        if 'writeFile' in data:
            args = [data['writeFile']]
            self.summary = 'Save ' + args[0]
            command = 'exec cat > "$1"'
        else:
            args = data['argv']
            self.summary = shlex.join(args)
            command = 'exec "$@"'
        return ['sudo', '-k', '-S', '-p', self.prompt, '--', 'sh', '-c',
                f'printf "{self.ok}\\n" >&2; {command}', '_', *args]

    def check(self):
        if self.cancelled:
            raise RuntimeError('Authorization cancelled')
        if not self.authorized and time.monotonic() >= self.deadline:
            raise RuntimeError('Authorization timed out')

    def stderr(self, text, process, final):
        if final:
            self.check()
            raise RuntimeError('Authorization failed')
        self.buffer = self.buffer[-len(self.ok):] + text
        if self.ok + '\n' in self.buffer:
            _, self.buffer = self.buffer.split(self.ok + '\n', 1)
            self.close()
            self.authorized = True
            return
        if self.prompt in self.buffer:
            self.buffer = self.buffer.split(self.prompt, 1)[1]
            with _lock:
                retry = self.challenge is not None
                _pending.pop(self.challenge, None)
                self.challenge = secrets.token_urlsafe()
                _pending[self.challenge] = self, process
            return {'type': 'auth_required', 'challengeId': self.challenge,
                    'target': self.target, 'summary': self.summary, 'retry': retry}
        if any(s in self.buffer.lower() for s in ('/dev/tty', 'must have a tty', 'terminal is required')):
            raise RuntimeError('Interactive terminal required; unsupported by this provider')

    def close(self):
        with _lock:
            _pending.pop(self.challenge, None)


def answer(data):
    challenge = data.get('challengeId')
    cancel = data.get('cancel') is True
    secret = data.get('secret')
    if (not isinstance(challenge, str) or set(data) != {'challengeId', 'cancel' if cancel else 'secret'}
            or not cancel and (not isinstance(secret, str) or any(c in secret for c in '\r\n\0')
                               or len(secret.encode()) > 511)):
        raise HTTPException(400, 'Invalid authorization response')
    data.clear()
    with _lock:
        pending = _pending.pop(challenge, None)
        if not pending:
            raise HTTPException(410, 'Authorization no longer pending')
        auth, process = pending
        auth.check()
        if cancel:
            auth.cancelled = True
            process.terminate()
        else:
            os.write(process.stdin.fileno(), secret.encode() + b'\n')
