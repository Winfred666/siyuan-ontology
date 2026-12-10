"""Synchronous HTTPX adapters for the SiYuan JSON REST API."""
from contextlib import contextmanager

import httpx

from .http import compact, connection


class NativeError(Exception):
    def __init__(self, payload):
        self.payload = payload
        super().__init__(payload['msg'])


NATIVE_ERRORS = (NativeError, httpx.HTTPError, httpx.InvalidURL, ValueError)


@contextmanager
def connect():
    url, headers = connection()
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


def restore(client, id, previous=None, **attrs):
    # The indexed getter may still report attrs that updateBlock removed from the tree.
    patch = {key: value.replace('\n', '_esc_newline_') for key, value in (previous or {}).items()
             if key not in {'id', 'updated'}}
    call(client, '/api/attr/setBlockAttrs', id=id, attrs={**patch, **attrs})


def geometry(id, value=None):
    """Read or replace parent-relative custom-canvas=x,y,width,height, preserving other attrs."""
    with connect() as client:
        attrs = call(client, '/api/attr/getBlockAttrs', id=id)
        if value is not None:
            request(client, '/api/attr/setBlockAttrs', id=id, attrs={'custom-canvas': value})
            try:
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
