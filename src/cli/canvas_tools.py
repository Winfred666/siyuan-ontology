"""Stdio MCP parity, sharing the CLI's native operations and rectangle planner."""
from .canvas import layout
from .create import create_node as create
from .native import events
from .provenance import provenance


def register(server, result):
    @server.tool()
    @provenance()
    def create_node(url: str, notebook: str, path: str, markdown: str, near: str, agent_uri: str,
                    side: str = 'right', gap: float = 24, block_limit: int = 20,
                    headers: dict[str, str] | None = None):
        """Create a 60x60 leaf beside a required same-parent anchor, scanning saved sibling geometry.
        side=right|below|left|above. Use native notebook,path,markdown; no overwrite or hierarchy moves.
        Prose/block-count warnings are advisory, excluding code/OpenUI. Preserve bookmarks.
        """
        return result(events(create, url, notebook, path, markdown, near, side, gap, block_limit, headers, agent_uri=agent_uri))

    @server.tool()
    def pack(url: str, node_ids: list[str], near: str | None = None, gap: float = 24,
             headers: dict[str, str] | None = None):
        """Compact non-overlapping same-parent bin packing; requires saved sibling geometry."""
        return result(events(layout, url, 'pack', node_ids, near=near, gap=gap, headers=headers))

    @server.tool()
    def stack(url: str, node_ids: list[str], axis: str = 'row', near: str | None = None, gap: float = 20,
              headers: dict[str, str] | None = None):
        """Uniform edge gaps in input order; axis=row|col. Change geometry, never hierarchy."""
        return result(events(layout, url, 'stack', node_ids, near=near, gap=gap, axis=axis, headers=headers))

    @server.tool()
    def align(url: str, node_ids: list[str], edge: str, headers: dict[str, str] | None = None):
        """Align selection bounds: left|center-x|right|top|center-y|bottom."""
        return result(events(layout, url, 'align', node_ids, edge=edge, headers=headers))

    @server.tool()
    def distribute(url: str, node_ids: list[str], axis: str, headers: dict[str, str] | None = None):
        """Equal edge gaps keeping outer endpoints; axis=horizontal|vertical."""
        return result(events(layout, url, 'distribute', node_ids, axis=axis, headers=headers))

    @server.tool()
    def move_group(url: str, node_ids: list[str], dx: float, dy: float, headers: dict[str, str] | None = None):
        """Translate same-parent nodes, preserving their relative offsets and sizes."""
        return result(events(layout, url, 'move-group', node_ids, dx=dx, dy=dy, headers=headers))
