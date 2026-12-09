"""Typer entrypoints for guarded creation and same-level canvas layout."""
import sys
from typing import Annotated

import typer

from .canvas import layout
from .create import create_node
from .native import events
from .provenance import provenance

Headers = Annotated[str, typer.Option(help='JSON headers with Authorization: Token <token>.')]
Near = Annotated[str | None, typer.Option(help='Optional same-parent anchor document ID.')]
Nodes = Annotated[list[str], typer.Argument(help='Same-parent document IDs, in sequence order.')]


def register(app, emit, parse):
    @app.command('create-node')
    @provenance(option=True)
    def create(url: str, notebook: str, path: str, markdown: str,
               near: Annotated[str, typer.Option(help='Required linked anchor document ID.')],
               agent_uri: str, side: str = 'right', gap: float = 24, block_limit: int = 20, headers: Headers = '{}'):
        """Create a 60x60 leaf beside an anchor; scan saved sibling geometry. Markdown - reads stdin."""
        emit(events(create_node, url, notebook, path, sys.stdin.read() if markdown == '-' else markdown,
                    near, side, gap, block_limit, parse(headers), agent_uri=agent_uri))

    @app.command('pack')
    def pack(url: str, node_ids: Nodes, near: Near = None, gap: float = 24, headers: Headers = '{}'):
        """Compact non-overlapping bin packing; requires saved sibling geometry."""
        emit(events(layout, url, 'pack', node_ids, near=near, gap=gap, headers=parse(headers)))

    @app.command('stack')
    def stack(url: str, node_ids: Nodes, axis: str = 'row', near: Near = None, gap: float = 20, headers: Headers = '{}'):
        """Uniform edge gaps in input order; axis=row|col. Geometry only."""
        emit(events(layout, url, 'stack', node_ids, near=near, axis=axis, gap=gap, headers=parse(headers)))

    @app.command('align')
    def align(url: str, node_ids: Nodes, edge: Annotated[str, typer.Option()], headers: Headers = '{}'):
        """Align to selection bounds: left|center-x|right|top|center-y|bottom."""
        emit(events(layout, url, 'align', node_ids, edge=edge, headers=parse(headers)))

    @app.command('distribute')
    def distribute(url: str, node_ids: Nodes, axis: Annotated[str, typer.Option()], headers: Headers = '{}'):
        """Equal edge gaps, keeping outer endpoints; axis=horizontal|vertical."""
        emit(events(layout, url, 'distribute', node_ids, axis=axis, headers=parse(headers)))

    @app.command('move-group')
    def move_group(url: str, node_ids: Nodes, dx: Annotated[float, typer.Option()], dy: Annotated[float, typer.Option()], headers: Headers = '{}'):
        """Translate the selection, preserving sizes and relative offsets."""
        emit(events(layout, url, 'move-group', node_ids, dx=dx, dy=dy, headers=parse(headers)))
