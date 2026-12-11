"""Stdio MCP parity, sharing the CLI's native operations and rectangle planner."""
from .canvas import layout
from .create import create_node as create
from .native import events
from .provenance import provenance


def register(server, result):
    @server.tool()
    @provenance()
    def create_node(notebook: str, path: str, markdown: str, near: str, agent_uri: str,
                    side: str = 'right', gap: float = 24, block_limit: int = 20):
        """Create a 60x60 leaf beside a required same-parent anchor, scanning saved sibling geometry.
        side=right|below|left|above. Use native notebook,path,markdown; no overwrite or hierarchy moves.
        Lint only created leaves; warnings are advisory. Code counts but skips prose/linebreak lint; OpenUI excluded. Preserve bookmarks.
        """
        return result(events(create, notebook, path, markdown, near, side, gap, block_limit, agent_uri=agent_uri))

    @server.tool()
    def pack(node_ids: list[str], near: str | None = None, gap: float = 24):
        """Compact non-overlapping same-parent bin packing; requires saved sibling geometry."""
        return result(events(layout, 'pack', node_ids, near=near, gap=gap))

    @server.tool()
    def stack(node_ids: list[str], axis: str = 'row', near: str | None = None, gap: float = 20):
        """Uniform edge gaps in input order; axis=row|col. Change geometry, never hierarchy."""
        return result(events(layout, 'stack', node_ids, near=near, gap=gap, axis=axis))

    @server.tool()
    def align(node_ids: list[str], edge: str):
        """Align selection bounds: left|center-x|right|top|center-y|bottom."""
        return result(events(layout, 'align', node_ids, edge=edge))

    @server.tool()
    def distribute(node_ids: list[str], axis: str):
        """Equal edge gaps keeping outer endpoints; axis=horizontal|vertical."""
        return result(events(layout, 'distribute', node_ids, axis=axis))

    @server.tool()
    def move_group(node_ids: list[str], dx: float, dy: float):
        """Translate same-parent nodes, preserving their relative offsets and sizes."""
        return result(events(layout, 'move-group', node_ids, dx=dx, dy=dy))
