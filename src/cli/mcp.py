from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

from .http import compact
from .http import execute as request_exec

server = MCPServer('siyuan-cli')


@server.tool(name='exec')
def execute(payload: dict[str, Any]) -> CallToolResult:
    """POST an unchanged JSON payload to the published /exec service."""
    content = []
    failed = False
    for text, error in request_exec(compact(payload)):
        content.append(TextContent(type='text', text=text))
        failed = failed or error
    return CallToolResult(content=content, is_error=failed)


def main():
    server.run(transport='stdio')


if __name__ == '__main__':
    main()
