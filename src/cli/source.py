import json
from collections.abc import Iterator
from urllib.parse import quote

from .http import compact, request

INVENTORY = '/plugin/private/ontology/prefabs'

GUIDANCE = (
    'List active sources at the live /plugin/private/{pluginName}/prefabs endpoint; '
    'search them and read /plugin/private/{pluginName}/prefabs/source/{filename}. '
    'Inspect definitions, Zod params, usage examples and fetch calls. '
    'Use run with the source-defined method, endpoint, headers and body (including POST /exec) '
    'and inspect the live response before writing ;;;openui. '
    'To create or fix a prefab, send edited TS/TSX as the raw body with develop to the live source URL. '
    'The server owns lint, compilation and publication. Read back accepted source/CJS; '
    'reopen/reload the frontend and inspect rendering separately. '
    'Set SIYUAN_URL and SIYUAN_TOKEN in the CLI or stdio MCP host environment. Use note-write/note_write for block.insert/append/prepend/update/delete, passing native REST fields plus action. Unknown or mismatched operations are rejected before HTTP. '
    'Deleting an existing block stages an empty paragraph for Accept/Reject; deleting an unaccepted NEW block removes it immediately. '
    'Touched blocks store plain visible text in custom-ontology-before-agent (__NEW__ for new blocks) and custom-agent-uri. Repeat edits preserve the baseline and update the source URI. Bookmarks and memo stay unchanged. Geometry-only operations preserve audit attrs. '
    'Lint is advisory and scoped to payload-touched leaf blocks: 100 prose words/CJK characters per block, paragraph linebreaks and a configurable leaf-block limit. Code counts but skips prose/linebreak lint; OpenUI and structural wrappers do not count. '
    'Use geometry-read/geometry_read and geometry-update/geometry_update for parent-relative custom-canvas=x,y,width,height. '
    'Create documents only with create-node/create_node(notebook,path,markdown,near); the linked anchor is required. '
    'Creation and pack/stack scan saved sibling geometry; missing geometry must be saved first. '
    'Use pack, stack, align, distribute and move-group/move_group for same-parent geometry only, never hierarchy moves. '
    'Native tools own validation. Read native state before retrying partial or interrupted writes.'
)


def search_source(url: str, query: str, headers: dict[str, str] | None = None) -> Iterator[tuple[str, bool]]:
    for text, error in request('GET', url, headers=headers):
        if error:
            yield text, error
            return
        matches = []
        for entry in json.loads(text)['body']['files']:
            name = entry['source']
            if not name.endswith(('.ts', '.tsx')):
                continue
            for source, error in request('GET', url.rstrip('/') + '/source/' + quote(name, safe=''), headers=headers):
                if error:
                    yield source, error
                    return
                matches.extend({'file': name, 'line': line, 'text': content}
                               for line, content in enumerate(json.loads(source)['body'].splitlines(), 1)
                               if query.casefold() in content.casefold())
        yield compact({'matches': matches}), False
