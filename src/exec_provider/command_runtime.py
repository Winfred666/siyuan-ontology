"""Ontology Canvas command endpoint for an externally supervised process runtime."""
import asyncio
import json
import os
import subprocess
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse, Response

from . import commands, file_api
from .command_stream import CommandResponse
from .elevation import Elevation, answer


def no_store_by_default(app):
    async def middleware(scope, receive, send):
        async def respond(message):
            if message['type'] == 'http.response.start':
                MutableHeaders(scope=message).setdefault('Cache-Control', 'no-store')
            await send(message)

        await app(scope, receive, respond)
    return middleware


app = FastAPI(lifespan=file_api.lifespan, redirect_slashes=False, docs_url=None, redoc_url=None, openapi_url=None)
trusted_origin = os.environ.get('ONTOLOGY_TRUSTED_ORIGIN')
app.add_middleware(CORSMiddleware, allow_origins=[trusted_origin or '*'],
                   allow_methods=['POST', 'GET', 'HEAD', 'PUT'],
                   allow_headers=['Content-Type', 'If-Match', 'If-None-Match', 'If-Modified-Since', 'Range', 'If-Range'],
                   expose_headers=['ETag', 'Content-Range', 'Accept-Ranges'])
app.add_middleware(no_store_by_default)


async def read_body(request: Request):
    size = int(request.headers.get('Content-Length', '0'))
    if not 0 <= size <= commands.LIMIT:
        raise HTTPException(413, 'invalid request size')
    raw = bytearray()
    async with asyncio.timeout(15):
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > commands.LIMIT:
                raise HTTPException(413, 'invalid request size')
    return bytes(raw)


async def read_json(request: Request):
    if not 0 < int(request.headers.get('Content-Length', '0')) <= commands.LIMIT:
        raise ValueError('invalid request size')
    data = json.loads(await read_body(request))
    if not isinstance(data, dict):
        raise TypeError('expected JSON object')
    return data


def require_trusted(request: Request):
    if trusted_origin in (None, '', '*', 'null') or request.headers.get('origin') != trusted_origin:
        raise HTTPException(403, 'Trusted host required')


def check_origin(request: Request):
    if trusted_origin and 'origin' in request.headers:
        require_trusted(request)


app.add_api_route('/fs/{runtime}/{path:path}', file_api.files, methods=['GET', 'HEAD', 'PUT'],
                  dependencies=[Depends(check_origin)])


@app.post('/exec/auth', dependencies=[Depends(require_trusted)])
def authorize(data: Annotated[dict, Depends(read_json)]):
    answer(data)
    return Response(status_code=204)


@app.post('/exec', operation_id='execute_command')
def execute(request: Request, data: Annotated[dict, Depends(read_json)]):
    elevate = data.pop('elevate', False)
    if not isinstance(elevate, bool):
        raise TypeError('expected boolean elevate')
    if elevate:
        require_trusted(request)
        return CommandResponse(data, Elevation())
    check_origin(request)
    if data.get('stream') is True:
        return CommandResponse(data)
    return JSONResponse(commands.execute(data))


async def error_response(request: Request, error: Exception):
    if isinstance(error, HTTPException):
        status, message = error.status_code, error.detail
        if status in (404, 405):
            status, message = 404, 'unknown route'
    else:
        status, message = next((code, message or str(error)) for kind, code, message in failures
                               if isinstance(error, kind))
        if request.scope['path'] == '/exec/auth':
            message = 'Invalid authorization response'
    return JSONResponse({'error': message}, status_code=status)


failures = [(commands.TransportUnavailable, 501, None),
            (FileNotFoundError, 404, 'file not found'),
            (subprocess.TimeoutExpired, 504, 'command exceeded 60 seconds'),
            (ValueError, 400, None), (TypeError, 400, None), (RuntimeError, 400, None),
            (OSError, 503, 'command unavailable'), (subprocess.SubprocessError, 503, 'command unavailable')]
for kind in [HTTPException, *(entry[0] for entry in failures)]:
    app.add_exception_handler(kind, error_response)
