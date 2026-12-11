from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from .canvas_tools import register
from .http import request
from .native import events, geometry
from .notes import note_write as write_native_note
from .provenance import provenance
from .source import GUIDANCE, INVENTORY, search_source

server = MCPServer('siyuan-cli', instructions=GUIDANCE)


def result(events) -> CallToolResult:
    content = []
    failed = False
    for text, error in events:
        content.append(TextContent(type='text', text=text))
        failed = failed or error
    return CallToolResult(content=content, is_error=failed)


@server.tool(name='list')
def list_sources() -> CallToolResult:
    """GET the live /prefabs inventory."""
    return result(request('GET', INVENTORY))


@server.tool()
def search(query: str) -> CallToolResult:
    """Search live TS/TSX from the /prefabs inventory for definitions, examples and fetch calls."""
    return result(search_source(INVENTORY, query))


@server.tool()
def read(url: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """GET accepted runtime source from /prefabs/source/{filename}."""
    return result(request('GET', url, headers=headers))


@server.tool()
def run(method: str, url: str, body: str = '',
        headers: dict[str, str] | None = None) -> CallToolResult:
    """Send unchanged standard HTTP to the source-defined URL; verify responses before OpenUI writes."""
    return result(request(method, url, body, headers))


@server.tool()
def develop(url: str, source: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """PUT edited TS/TSX to the live source URL. Server owns lint/compile; read back then inspect rendering."""
    return run('PUT', url, source, {'Content-Type': 'text/plain; charset=utf-8', **(headers or {})})


@server.tool()
@provenance()
def note_write(tool: str, arguments: dict, agent_uri: str, block_limit: int = 20) -> CallToolResult:
    """Wrap native REST block.insert/append/prepend/update/delete; use create_node for documents.
    Use native block REST fields. Preserve bookmarks; lint only payload-touched leaves for prose length,
    paragraph linebreaks and block_limit (<=0 disables counts). Code counts but is exempt from prose/linebreak
    warnings; OpenUI and wrappers do not count. Native tools own validation.
    """
    return result(events(write_native_note, tool, arguments, block_limit, agent_uri=agent_uri))


@server.tool()
def geometry_read(id: str) -> CallToolResult:
    """Read native custom-canvas over HTTP REST."""
    return result(events(geometry, id))


@server.tool()
def geometry_update(id: str, value: str) -> CallToolResult:
    """Set parent-relative custom-canvas=x,y,width,height; preserve other attrs and user bookmarks; read back."""
    return result(events(geometry, id, value))


register(server, result)


def main():
    server.run(transport='stdio')


if __name__ == '__main__':
    main()
