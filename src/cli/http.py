import json
import os
from collections.abc import Iterator
from typing import Any

import httpx


def compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def execute(payload: str) -> Iterator[tuple[str, bool]]:
    url = os.environ.get('ONTOLOGY_BACKEND_URL', 'http://127.0.0.1:50572').rstrip('/')
    try:
        with httpx.stream('POST', url + '/exec', content=payload.encode('utf-8'),
                          headers={'Content-Type': 'application/json'}, timeout=65) as response:
            if response.headers.get('Content-Type', '').split(';')[0] == 'text/event-stream':
                for line in response.iter_lines():
                    if line.startswith('data:'):
                        yield compact(json.loads(line[5:])), response.is_error
            else:
                response.read()
                yield compact(response.json()), response.is_error
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as error:
        yield compact({'error': str(error)}), True
