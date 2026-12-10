"""Typer entrypoints for guarded creation and same-level canvas layout."""
import sys
from typing import Annotated

import typer

from .canvas import layout
from .create import create_node
from .native import events
from .provenance import provenance

Near = Annotated[str | None, typer.Option(help='Optional same-parent anchor document ID.')]
Nodes = Annotated[list[str], typer.Argument(help='Same-parent document IDs, in sequence order.')]


def register(app, emit):
    @app.command('create-node')
    @provenance(option=True)
    def create(notebook: str, path: str, markdown: str,
               near: Annotated[str, typer.Option(help='Required linked anchor document ID.')],
               agent_uri: str, side: str = 'right', gap: float = 24, block_limit: int = 20):
        """Create a 60x60 leaf beside an anchor; scan saved sibling geometry. Markdown - reads stdin."""
        emit(events(create_node, notebook, path, sys.stdin.read() if markdown == '-' else markdown,
                    near, side, gap, block_limit, agent_uri=agent_uri))

    @app.command('pack')
    def pack(node_ids: Nodes, near: Near = None, gap: float = 24):
        """Compact non-overlapping bin packing; requires saved sibling geometry."""
        emit(events(layout, 'pack', node_ids, near=near, gap=gap))

    @app.command('stack')
    def stack(node_ids: Nodes, axis: str = 'row', near: Near = None, gap: float = 20):
        """Uniform edge gaps in input order; axis=row|col. Geometry only."""
        emit(events(layout, 'stack', node_ids, near=near, axis=axis, gap=gap))

    @app.command('align')
    def align(node_ids: Nodes, edge: Annotated[str, typer.Option()]):
        """Align to selection bounds: left|center-x|right|top|center-y|bottom."""
        emit(events(layout, 'align', node_ids, edge=edge))

    @app.command('distribute')
    def distribute(node_ids: Nodes, axis: Annotated[str, typer.Option()]):
        """Equal edge gaps, keeping outer endpoints; axis=horizontal|vertical."""
        emit(events(layout, 'distribute', node_ids, axis=axis))

    @app.command('move-group')
    def move_group(node_ids: Nodes, dx: Annotated[float, typer.Option()], dy: Annotated[float, typer.Option()]):
        """Translate the selection, preserving sizes and relative offsets."""
        emit(events(layout, 'move-group', node_ids, dx=dx, dy=dy))
