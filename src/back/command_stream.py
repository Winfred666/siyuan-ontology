"""ASGI command SSE with bounded pipe IO and disconnect-owned process groups."""
import codecs
import json
import os
import selectors
import subprocess
import time

import anyio
from starlette.responses import StreamingResponse

from . import commands

HEARTBEAT = 5


class CommandResponse(StreamingResponse):
    def __init__(self, data):
        cwd, argv, _ = commands.resolve(data)
        self.process = subprocess.Popen(
            argv, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            start_new_session=True,
            env={key: value for key, value in os.environ.items() if key not in {'OKF_TOKEN', 'OKF_DB_PATH'}})
        self.frames = self.generate(data)
        headers = {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
        super().__init__(self.frames, headers=headers)

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Cleanup must outlive ASGI disconnect cancellation, even before the first frame.
            with anyio.CancelScope(shield=True):
                await anyio.to_thread.run_sync(self.close)

    def close(self):
        self.frames.close()
        commands.stop(self.process)
        for pipe in (self.process.stdin, self.process.stdout, self.process.stderr):
            pipe.close()

    def encode(self, event):
        yield ('data: ' + json.dumps(event) + '\n\n').encode()

    def generate(self, data):
        process = self.process
        yield b': ready\n\n'
        last = time.monotonic()
        pending = memoryview(data.get('stdin', '').encode())
        decoders = {name: codecs.getincrementaldecoder('utf-8')('replace') for name in ('stdout', 'stderr')}
        sizes = {'stdout': 0, 'stderr': 0}
        try:
            with selectors.DefaultSelector() as selector:
                for name in ('stdin', 'stdout', 'stderr'):
                    pipe = getattr(process, name)
                    os.set_blocking(pipe.fileno(), False)
                    if name == 'stdin' and not pending:
                        pipe.close()
                    else:
                        selector.register(pipe, selectors.EVENT_WRITE if name == 'stdin' else selectors.EVENT_READ, name)
                while selector.get_map() or process.poll() is None:
                    now = time.monotonic()
                    if now - last >= HEARTBEAT:
                        yield b': heartbeat\n\n'
                        last = now
                    for key, _ in selector.select(0.1):
                        pipe, name = key.fileobj, key.data
                        if name == 'stdin':
                            try:
                                pending = pending[os.write(pipe.fileno(), pending[:65536]):]
                            except BrokenPipeError:
                                pending = pending[:0]
                            if not pending:
                                selector.unregister(pipe)
                                pipe.close()
                            continue
                        chunk = os.read(pipe.fileno(), 65536)
                        sizes[name] += len(chunk)
                        if sizes[name] > commands.LIMIT:
                            raise ValueError('command output exceeds 2 MiB')
                        text = decoders[name].decode(chunk, final=not chunk)
                        if text:
                            yield from self.encode({'type': name, 'text': text})
                            last = time.monotonic()
                        if not chunk:
                            selector.unregister(pipe)
                            pipe.close()
                    yield b''  # Give ASGI a cancellation point for silent commands.
            terminal = {'type': 'exit', 'exit_code': process.wait()}
        except (OSError, ValueError, RuntimeError) as error:
            terminal = {'type': 'error', 'error': str(error)}
        yield from self.encode(terminal)
