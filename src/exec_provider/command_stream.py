"""ASGI command SSE with portable bounded pipe readers and owned process cleanup."""
import codecs
import json
import queue
import subprocess
import threading
import time

import anyio
from starlette.responses import StreamingResponse

from . import commands

HEARTBEAT = 5


class CommandResponse(StreamingResponse):
    def __init__(self, data):
        cwd, argv, _ = commands.resolve(data)
        self.process = commands.spawn(argv, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.closed = threading.Event()
        self.events = queue.Queue(maxsize=8)
        self.workers = []
        self.frames = self.generate(data)
        headers = {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
        super().__init__(self.frames, headers=headers)

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            with anyio.CancelScope(shield=True):
                await anyio.to_thread.run_sync(self.close)

    def close(self):
        self.closed.set()
        commands.stop(self.process)
        self.frames.close()
        for worker in self.workers:
            worker.join()
        for pipe in (self.process.stdin, self.process.stdout, self.process.stderr):
            pipe.close()

    def publish(self, name, value):
        while not self.closed.is_set():
            try:
                self.events.put((name, value), timeout=.1)
                return True
            except queue.Full:
                pass
        return False

    def read(self, name):
        pipe = getattr(self.process, name)
        try:
            while not self.closed.is_set():
                chunk = pipe.read1(65536)
                if not self.publish(name, chunk) or not chunk:
                    break
        except OSError as error:
            self.publish(name, error)

    def write(self, data):
        try:
            with self.process.stdin as pipe:
                pipe.write(data.get('stdin', '').encode())
                pipe.flush()
        except BrokenPipeError:
            pass
        except OSError as error:
            self.publish('stdin', error)

    def encode(self, event):
        yield ('data: ' + json.dumps(event) + '\n\n').encode()

    def generate(self, data):
        yield b': ready\n\n'
        self.workers = [threading.Thread(target=fn, args=(arg,), daemon=True)
                        for fn, arg in [(self.read, 'stdout'), (self.read, 'stderr'), (self.write, data)]]
        for worker in self.workers:
            worker.start()
        last = time.monotonic()
        decoders = {name: codecs.getincrementaldecoder('utf-8')('replace') for name in ('stdout', 'stderr')}
        sizes = {'stdout': 0, 'stderr': 0}
        active = set(sizes)
        try:
            while active or self.process.poll() is None:
                now = time.monotonic()
                if now - last >= HEARTBEAT:
                    yield b': heartbeat\n\n'
                    last = now
                try:
                    name, chunk = self.events.get(timeout=.1)
                except queue.Empty:
                    yield b''  # Cancellation point for silent commands.
                    continue
                if isinstance(chunk, OSError):
                    raise chunk
                sizes[name] += len(chunk)
                if sizes[name] > commands.LIMIT:
                    raise ValueError('command output exceeds 2 MiB')
                text = decoders[name].decode(chunk, final=not chunk)
                if text:
                    yield from self.encode({'type': name, 'text': text})
                    last = time.monotonic()
                if not chunk:
                    active.remove(name)
            terminal = {'type': 'exit', 'exit_code': self.process.wait()}
        except (OSError, ValueError, RuntimeError) as error:
            terminal = {'type': 'error', 'error': str(error)}
        yield from self.encode(terminal)
