import json
import sys
from typing import Annotated

import typer

from .canvas_commands import register
from .http import compact, request
from .native import events, geometry
from .notes import note_write
from .provenance import provenance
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


@app.command('note-write')
@provenance(option=True)
def write_note(url: str, tool: str,
               arguments: Annotated[str, typer.Argument(help='Native block REST fields plus action as JSON, or - for stdin.')],
               agent_uri: str,
               block_limit: Annotated[int, typer.Option(help='Advisory document block limit; <=0 disables. Code/OpenUI excluded.')] = 20,
               headers: Headers = '{}'):
    """Wrap block.insert/append/prepend/update over localhost REST; use create-node for new documents."""
    args = parse_headers(sys.stdin.read() if arguments == '-' else arguments)
    emit(events(note_write, url, tool, args, block_limit, parse_headers(headers), agent_uri=agent_uri))


@app.command('geometry-read')
def read_geometry(url: str, id: str, headers: Headers = '{}'):
    """Read the document's native custom-canvas attribute over HTTP REST."""
    emit(events(geometry, url, id, headers=parse_headers(headers)))


@app.command('geometry-update')
def update_geometry(url: str, id: str, value: str, headers: Headers = '{}'):
    """Set custom-canvas to parent-relative x,y,width,height; preserve other attrs and user bookmarks."""
    emit(events(geometry, url, id, value, parse_headers(headers)))


@app.command('mcp')
def mcp():
    """Run the same helpers as stdio MCP tools. No HTTP server."""
    from .mcp import main as run_stdio

    run_stdio()


register(app, emit, parse_headers)


def main():
    app(prog_name='siyuan-cli')


if __name__ == '__main__':
    main()
