import json
from collections.abc import Iterator
from typing import Any

import httpx


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def request(method: str, url: str, body: str | None = None,
            headers: dict[str, str] | None = None) -> Iterator[tuple[str, bool]]:
    try:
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
