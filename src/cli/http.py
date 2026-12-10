import json
import os
from collections.abc import Iterator
from typing import Any

import httpx


def connection():
    message = 'Set SIYUAN_URL to an http(s) base URL and SIYUAN_TOKEN to a nonempty API token.'
    try:
        url = httpx.URL(os.environ.get('SIYUAN_URL', ''))
    except httpx.InvalidURL as error:
        raise ValueError(message) from error
    token = os.environ.get('SIYUAN_TOKEN', '')
    if (url.scheme not in {'http', 'https'} or not url.host or url.query or url.fragment or url.userinfo
            or not token or any(not 33 <= ord(char) <= 126 for char in token)):
        raise ValueError(message)
    return str(url).rstrip('/'), {'Authorization': 'Token ' + token}


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def request(method: str, url: str, body: str | None = None,
            headers: dict[str, str] | None = None) -> Iterator[tuple[str, bool]]:
    try:
        base, auth = connection()
        url = base + url if url.startswith('/') else url
        target, origin = httpx.URL(url), httpx.URL(base)
        if (target.scheme, target.host, target.port) != (origin.scheme, origin.host, origin.port):
            auth = {}
        headers = httpx.Headers(headers)
        headers.update(auth)
        with httpx.stream(method, url, content=body.encode('utf-8') if body is not None else None,
                          headers=headers, timeout=65) as response:
            def result(value):
                return compact({'status': response.status_code, 'headers': dict(response.headers), 'body': value}), response.is_error

            content_type = response.headers.get('Content-Type', '').split(';')[0]
            if content_type == 'text/event-stream':
                data = []
                for line in response.iter_lines():
                    if line.startswith('data:'):
                        data.append(line[5:].removeprefix(' '))
                    elif not line and data:
                        yield result(json.loads('\n'.join(data)))
                        data.clear()
            else:
                response.read()
                yield result(response.json() if 'json' in content_type else response.text)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as error:
        yield compact({'error': str(error)}), True
