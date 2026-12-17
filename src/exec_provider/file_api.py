import asyncio
import hashlib
import os
import posixpath
import secrets
import stat
from collections import defaultdict
from contextlib import AsyncExitStack, asynccontextmanager, nullcontext, suppress
from functools import partial
from types import SimpleNamespace
from typing import Annotated
from urllib.parse import unquote
from weakref import WeakValueDictionary

import anyio
import asyncssh
from fastapi import Depends, HTTPException, Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.staticfiles import StaticFiles

from .commands import TransportUnavailable
from .runtime_routes import runtime_routes

IDLE_SECONDS = 300
MISSING = (FileNotFoundError, asyncssh.SFTPNoSuchFile, asyncssh.SFTPNoSuchPath)
DENIED = (PermissionError, asyncssh.SFTPPermissionDenied)
REVALIDATE = {'Cache-Control': 'private, no-cache'}
is_not_modified = StaticFiles().is_not_modified


class LocalFiles:
    realpath = partial(asyncio.to_thread, os.path.realpath)
    remove = partial(asyncio.to_thread, os.remove)
    chmod = partial(asyncio.to_thread, os.chmod)
    posix_rename = partial(asyncio.to_thread, os.replace)

    @asynccontextmanager
    async def open(self, path, mode, attrs=None):
        opener = partial(os.open, mode=attrs.permissions) if attrs else None
        async with await anyio.open_file(path, mode, opener=opener) as file:
            yield file
            if mode == 'xb':
                await file.flush()
                await asyncio.to_thread(os.fsync, file.fileno())

    def attrs(self, info):
        return asyncssh.SFTPAttrs(permissions=info.st_mode, size=info.st_size, mtime=info.st_mtime)

    async def lstat(self, path):
        return self.attrs(await asyncio.to_thread(os.lstat, path))

    async def readdir(self, path):
        def scan():
            with os.scandir(path) as entries:
                return [asyncssh.SFTPName(e.name, attrs=self.attrs(e.stat(follow_symlinks=False))) for e in entries]
        return await asyncio.to_thread(scan)


local = LocalFiles()


class SFTPSession:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.connection = self.timer = None
        self.users = 0

    def close(self):
        if self.timer:
            self.timer.cancel()
        if self.connection:
            self.connection.close()
            self.client = self.connection = None

    @asynccontextmanager
    async def use(self, target):
        async with self.lock:
            if self.timer:
                self.timer.cancel()
            if not self.connection or self.connection.is_closed():
                user, _, host = target.rpartition('@')
                self.connection = await asyncssh.connect(host, username=user or (), keepalive_interval=30)
                try:
                    self.client = await self.connection.start_sftp_client()
                except BaseException:
                    self.close()
                    raise
            self.users += 1
        client = self.client
        try:
            yield client
        except (asyncssh.SFTPConnectionLost, asyncssh.SFTPNoConnection):
            if client is self.client:
                self.close()
            raise
        finally:
            self.users -= 1
            if not self.users:
                self.timer = asyncio.get_running_loop().call_later(IDLE_SECONDS, self.close)


@asynccontextmanager
async def lifespan(app):
    app.state.sessions = defaultdict(SFTPSession)
    app.state.edits = WeakValueDictionary()
    try:
        yield
    finally:
        for session in app.state.sessions.values():
            session.close()


async def resources():
    try:
        async with AsyncExitStack() as stack:
            yield stack
    except MISSING:
        raise FileNotFoundError from None
    except DENIED:
        raise HTTPException(403, 'Access denied') from None
    except (asyncssh.Error, OSError):
        raise HTTPException(502, 'File access failed') from None


def forbidden(path):
    return any(part in {'.ssh', '.gnupg', '.env', '..'} or part.startswith('.env.')
               for part in unquote(path).casefold().replace('\\', '/').split('/'))


async def resolve(fs, path):
    try:
        path = await fs.realpath(path)
    except MISSING:
        parent, name = posixpath.split(path)
        path = posixpath.join(await fs.realpath(parent), name)
    if forbidden(path):
        raise HTTPException(403, 'Forbidden path')
    return path


async def listing(fs, path):
    result = []
    for entry in await fs.readdir(path):
        name, info = entry.filename, entry.attrs
        if name in ('.', '..') or forbidden(name):
            continue
        if stat.S_ISLNK(info.permissions):
            try:
                target = await resolve(fs, posixpath.join(path, name))
                info = await fs.lstat(target)
            except (*MISSING, *DENIED, HTTPException):
                continue
        result.append({'name': name, 'size': info.size, 'mtime': info.mtime, 'isDir': stat.S_ISDIR(info.permissions)})
    result.sort(key=lambda e: (not e['isDir'], e['name']))
    return JSONResponse(result)


class RuntimeFile(FileResponse):
    def _open_file(self):
        return nullcontext(self.reader)

    def revalidate(self, headers, edit):
        # Starlette strips W/ from request tags only. Compare before marking metadata tags weak.
        matched = is_not_modified(self.headers, headers)
        if not edit:
            self.headers['etag'] = 'W/' + self.headers['etag']
        if matched:
            return Response(status_code=304, headers={**REVALIDATE, 'ETag': self.headers['etag'],
                                                      'Last-Modified': self.headers['last-modified']})
        return self


async def content_tag(reader, size=None, snapshot=None):
    digest = hashlib.sha256()
    while size != 0:
        length = FileResponse.chunk_size if size is None else min(size, FileResponse.chunk_size)
        chunk = await reader.read(length)
        if not chunk:
            break
        digest.update(chunk)
        if size is not None:
            size -= len(chunk)
        if snapshot is not None:
            await snapshot.write(chunk)
    return f'"{digest.hexdigest()}"'


async def check_version(fs, path, expected):
    info = None
    with suppress(*MISSING):
        info = await fs.lstat(path)
    if info is None and expected is None:
        return None
    if expected and info and stat.S_ISREG(info.permissions):
        async with fs.open(path, 'rb') as reader:
            if expected == await content_tag(reader):
                return info.permissions & 0o777
    raise HTTPException(412, 'File changed on disk; reopen before saving')


async def save(request, fs, path):
    expected = request.headers.get('if-match')
    if expected and 'if-none-match' in request.headers:
        raise HTTPException(412, 'Conflicting preconditions')
    if not expected and request.headers.get('if-none-match') != '*':
        raise HTTPException(428, 'Use If-Match for edits or If-None-Match: * for creation')
    temp = posixpath.join(posixpath.dirname(path), '.' + secrets.token_hex(16))
    file = None
    digest = hashlib.sha256()
    try:
        async with fs.open(temp, 'xb', asyncssh.SFTPAttrs(permissions=0o600)) as file:
            async for chunk in request.stream():
                digest.update(chunk)
                await file.write(chunk)
        async with request.app.state.edits.setdefault((fs, path), asyncio.Lock()):
            mode = await check_version(fs, path, expected)
            if mode is not None:
                await fs.chmod(temp, mode)
            await fs.posix_rename(temp, path)
    except BaseException:
        if file is not None:
            with suppress(*MISSING):
                await fs.remove(temp)
        raise
    return Response(status_code=204 if expected else 201, headers={'ETag': f'"{digest.hexdigest()}"'})


async def files(request: Request, runtime: str, path: str, stack: Annotated[AsyncExitStack, Depends(resources)],
                edit: bool = False):
    if forbidden(path):
        raise HTTPException(403, 'Forbidden path')
    target = runtime_routes(os.environ.get('ONTOLOGY_RUNTIME_ROUTES')).get(runtime)
    if not target:
        raise ValueError(f'unknown runtime: {runtime}')
    fs = local
    if target.startswith('ssh:'):
        session = request.app.state.sessions[runtime, target]
        fs = await stack.enter_async_context(session.use(target[4:]))
    elif target != 'local':
        raise TransportUnavailable('File access requires local or SSH')

    path = await resolve(fs, '/' + path.lstrip('/'))
    if request.method == 'PUT':
        return await save(request, fs, path)
    info = await fs.lstat(path)
    if stat.S_ISDIR(info.permissions):
        return await listing(fs, path)
    if not stat.S_ISREG(info.permissions):
        raise HTTPException(403, 'Not a regular file')
    reader = await stack.enter_async_context(fs.open(path, 'rb'))
    metadata = (await asyncio.to_thread(os.fstat, reader.fileno()) if fs is local else
                SimpleNamespace(st_size=info.size, st_mtime=info.mtime))
    response = RuntimeFile(path, stat_result=metadata, headers=REVALIDATE)
    response.reader = reader
    if edit:
        snapshot = None
        if request.method == 'GET':
            snapshot = await stack.enter_async_context(anyio.SpooledTemporaryFile(max_size=response.chunk_size))
        response.headers['etag'] = await content_tag(reader, metadata.st_size, snapshot)
        if snapshot is not None:
            response.headers['content-length'] = str(await snapshot.tell())
            await snapshot.seek(0)
            response.reader = snapshot
    elif fs is local:
        version = (metadata.st_dev, metadata.st_ino, metadata.st_size, metadata.st_mtime_ns, metadata.st_ctime_ns)
        response.headers['etag'] = '"' + '-'.join(format(value, 'x') for value in version) + '"'
    return response.revalidate(request.headers, edit)
