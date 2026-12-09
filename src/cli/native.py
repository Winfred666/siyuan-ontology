"""Synchronous HTTPX adapters for the localhost SiYuan JSON API."""
from contextlib import contextmanager

import httpx

from .http import compact


class NativeError(Exception):
    def __init__(self, payload):
        self.payload = payload
        super().__init__(payload['msg'])


NATIVE_ERRORS = (NativeError, httpx.HTTPError, httpx.InvalidURL, ValueError)


@contextmanager
def connect(url, headers):
    origin = httpx.URL(url)
    if origin.scheme != 'http' or origin.host not in {'localhost', '127.0.0.1', '::1'} or origin.path not in {'', '/'}:
        raise ValueError('Use the localhost SiYuan HTTP origin, without an endpoint path.')
    with httpx.Client(base_url=url, headers=headers, timeout=65) as client:
        yield client


def request(client, route, **arguments):
    response = client.post(route, json=arguments)
    response.raise_for_status()
    payload = response.json()
    if payload['code'] != 0:
        raise NativeError(payload)
    return payload


def call(client, route, **arguments):
    return request(client, route, **arguments)['data']


def propose(client, id, previous=None, agent_uri=None):
    current = call(client, '/api/attr/getBlockAttrs', id=id)
    previous = previous or {}
    patch = {key: value for key, value in previous.items() if key not in current and key not in {'id', 'updated'}}
    bookmark = previous.get('bookmark') or current.get('bookmark')
    if previous.get('bookmark') and current.get('bookmark') != bookmark:
        patch['bookmark'] = bookmark
    if not bookmark:
        patch['bookmark'] = 'agent-proposed'
    if agent_uri is not None:
        patch['custom-agent-uri'] = agent_uri
    if patch:
        call(client, '/api/attr/setBlockAttrs', id=id, attrs=patch)
    return not bookmark


def geometry(url, id, value=None, headers=None):
    """Read or replace parent-relative custom-canvas=x,y,width,height, preserving other attrs."""
    with connect(url, headers) as client:
        attrs = call(client, '/api/attr/getBlockAttrs', id=id)
        if value is not None:
            request(client, '/api/attr/setBlockAttrs', id=id, attrs={'custom-canvas': value})
            try:
                propose(client, id)
                attrs = call(client, '/api/attr/getBlockAttrs', id=id)
            except NATIVE_ERRORS as error:
                return {'geometry_applied': True, 'error': str(error), 'id': id}, True
        return {'id': id, 'custom-canvas': attrs.get('custom-canvas', '')}, False


def events(operation, *args, **kwargs):
    try:
        payload, failed = operation(*args, **kwargs)
        return [(compact(payload), failed)]
    except NATIVE_ERRORS as error:
        # No retries: a transport failure during a native write may have committed.
        payload = {'error': str(error), 'guidance': 'Read current native state before retrying a write.'}
        if isinstance(error, NativeError):
            payload['native'] = error.payload
        return [(compact(payload), True)]
