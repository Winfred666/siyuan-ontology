from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from .canvas_tools import register
from .http import request
from .native import events, geometry
from .notes import note_write as write_native_note
from .provenance import provenance
from .source import GUIDANCE, search_source

server = MCPServer('siyuan-cli', instructions=GUIDANCE)


def result(events) -> CallToolResult:
    content = []
    failed = False
    for text, error in events:
        content.append(TextContent(type='text', text=text))
        failed = failed or error
    return CallToolResult(content=content, is_error=failed)


@server.tool(name='list')
def list_sources(url: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """GET the live /prefabs inventory."""
    return result(request('GET', url, headers=headers))


@server.tool()
def search(url: str, query: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """Search live TS/TSX from the /prefabs inventory for definitions, examples and fetch calls."""
    return result(search_source(url, query, headers))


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
def note_write(url: str, tool: str, arguments: dict, agent_uri: str, block_limit: int = 20,
               headers: dict[str, str] | None = None) -> CallToolResult:
    """Wrap native REST block.insert/append/prepend/update; use create_node for documents.
    Use native block REST fields. Preserve bookmarks; warn above 100 prose words/CJK characters per block
    or block_limit document blocks (<=0 disables). Code/OpenUI excluded. Native tools own validation.
    """
    return result(events(write_native_note, url, tool, arguments, block_limit, headers, agent_uri=agent_uri))


@server.tool()
def geometry_read(url: str, id: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """Read native custom-canvas over HTTP REST."""
    return result(events(geometry, url, id, headers=headers))


@server.tool()
def geometry_update(url: str, id: str, value: str, headers: dict[str, str] | None = None) -> CallToolResult:
    """Set parent-relative custom-canvas=x,y,width,height; preserve other attrs and user bookmarks; read back."""
    return result(events(geometry, url, id, value, headers))


register(server, result)


def main():
    server.run(transport='stdio')


if __name__ == '__main__':
    main()
