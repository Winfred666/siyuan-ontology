import json
import sys
from typing import Annotated

import typer

from .http import compact, request
from .source import GUIDANCE, search_source

app = typer.Typer(help=GUIDANCE, add_completion=False)
Headers = Annotated[str, typer.Option(help='JSON object of HTTP headers, including authentication when required.')]


def emit(results):
    failed = False
    for text, error in results:
        typer.echo(text)
        failed = failed or error
    if failed:
        raise typer.Exit(1)


def parse_headers(headers):
    try:
        return json.loads(headers)
    except ValueError as error:
        emit([(compact({'error': str(error)}), True)])


@app.command('list')
def list_sources(url: str, headers: Headers = '{}'):
    """GET the live /prefabs inventory."""
    emit(request('GET', url, headers=parse_headers(headers)))


@app.command('search')
def search(url: str, query: str, headers: Headers = '{}'):
    """Search live TS/TSX from the /prefabs inventory; return filename, line and source text."""
    emit(search_source(url, query, parse_headers(headers)))


@app.command('read')
def read(url: str, headers: Headers = '{}'):
    """GET accepted runtime source from /prefabs/source/{filename}."""
    emit(request('GET', url, headers=parse_headers(headers)))


@app.command('run')
def run(method: str, url: str,
        body: Annotated[str | None, typer.Option(help='Unchanged HTTP body; - reads stdin.')] = None,
        headers: Headers = '{}'):
    """Send standard HTTP; print status, headers and body as compact JSON, or one line per SSE event."""
    emit(request(method, url, sys.stdin.read() if body == '-' else body, parse_headers(headers)))


@app.command('develop')
def develop(url: str, source: Annotated[str, typer.Argument(help='Raw edited source, or - for stdin.')] = '-',
            headers: Headers = '{"Content-Type":"text/plain; charset=utf-8"}'):
    """PUT raw prefab source to /prefabs/source/{filename}; report server lint/compile acceptance or rejection."""
    run('PUT', url, source, headers)


@app.command('mcp')
def mcp():
    """Run the same helpers as stdio MCP tools. No HTTP server."""
    from .mcp import main as run_stdio

    run_stdio()


def main():
    app(prog_name='siyuan-cli')


if __name__ == '__main__':
    main()
