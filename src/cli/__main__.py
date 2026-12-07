import sys
from typing import Annotated

import typer

from .http import execute as request_exec

app = typer.Typer(help='HTTP-only adapters for published ontology services.', add_completion=False)


@app.command('exec')
def execute(payload: Annotated[str, typer.Argument(help='JSON body, or - to read it from stdin.')] = '-'):
    """POST /exec and print compact JSON, one line per streaming event."""
    failed = False
    for text, error in request_exec(sys.stdin.read() if payload == '-' else payload):
        typer.echo(text)
        failed = failed or error
    if failed:
        raise typer.Exit(1)


@app.command('mcp')
def mcp():
    """Run the stdio MCP adapter for the same published services."""
    from .mcp import main as run_stdio

    run_stdio()


def main():
    app(prog_name='siyuan-cli')


if __name__ == '__main__':
    main()
