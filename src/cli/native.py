"""Small adapters for the host's native HTTP MCP tools."""
import re
from contextlib import asynccontextmanager

from anyio import BrokenResourceError, ClosedResourceError, EndOfStream
from mcp import ClientSession
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client
from mcp.shared.exceptions import MCPError

from .http import compact

BLOCK_ID = r'\d{14}-[a-z0-9]{7}'


def text_of(reply):
    return '\n'.join(item.text for item in reply.content if item.type == 'text')


class NativeError(Exception):
    pass


NATIVE_ERRORS = (NativeError, MCPError, ExceptionGroup, OSError, ValueError, RuntimeError,
                 BrokenResourceError, ClosedResourceError, EndOfStream)


async def call(session, tool, **arguments):
    reply = await session.call_tool(tool, arguments)
    if reply.is_error:
        raise NativeError(text_of(reply))
    return reply


@asynccontextmanager
async def connect(url, headers):
    async with (create_mcp_http_client(headers=headers) as client,
                streamable_http_client(url, http_client=client) as streams,
                ClientSession(*streams) as session):
        await session.initialize()
        yield session


def attributes(reply):
    # The installed attr.get returns bullet-form text, including multiline values.
    return {key: value.removesuffix('\n') for key, value in re.findall(
        r'^- ([^:\n]+): ([\s\S]*?)(?=\n- [^:\n]+: |\Z)', text_of(reply), re.MULTILINE)}


def attribute(reply, name):
    return attributes(reply).get(name, '')


async def propose(session, id, previous=None):
    current = attributes(await call(session, 'attr', action='get', id=id))
    previous = previous or {}
    patch = {key: value for key, value in previous.items() if key not in current and key not in {'id', 'updated'}}
    bookmark = previous.get('bookmark') or current.get('bookmark')
    if previous.get('bookmark') and current.get('bookmark') != bookmark:
        patch['bookmark'] = bookmark
    if not bookmark:
        patch['bookmark'] = 'agent-proposed'
    if patch:
        await call(session, 'attr', action='set', id=id, attrs=patch)
    return not bookmark


async def geometry(url, id, value=None, headers=None):
    """Read or replace native custom-canvas=x,y,width,height; coordinates are parent-relative."""
    async with connect(url, headers) as session:
        attrs = await call(session, 'attr', action='get', id=id)
        if value is not None:
            reply = await session.call_tool('attr', {'action': 'set', 'id': id, 'attrs': {'custom-canvas': value}})
            if reply.is_error:
                return {'native': reply.model_dump(mode='json', by_alias=True, exclude_none=True)}, True
            try:
                await propose(session, id)
            except NATIVE_ERRORS as error:
                return {'geometry_applied': True, 'error': str(error), 'id': id}, True
            attrs = await call(session, 'attr', action='get', id=id)
        return {'id': id, 'custom-canvas': attribute(attrs, 'custom-canvas')}, False


async def events(operation, *args, **kwargs):
    try:
        payload, failed = await operation(*args, **kwargs)
        return [(compact(payload), failed)]
    except NATIVE_ERRORS as error:
        # No retries: a transport failure during a native write may have committed.
        return [(compact({'error': str(error), 'guidance': 'Read current native state before retrying a write.'}), True)]
