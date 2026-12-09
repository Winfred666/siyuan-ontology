"""Anchor-guarded native document creation, never a raw note-write operation."""
from pathlib import PurePosixPath

from .canvas import apply, document, node_id, read_rect, siblings
from .layout import beside, number
from .native import NATIVE_ERRORS, call, connect, propose, request
from .notes import snapshot
from .prose import warnings
from .provenance import validate


def create_node(url, notebook, path, markdown, near, side='right', gap=24, block_limit=20, headers=None, agent_uri=None):
    """Create a 60x60 leaf beside a same-parent anchor, scanning occupied sibling boxes.

    Uses native notebook,path,markdown fields. near is required; no grouping, collapse,
    hierarchy moves or existing-document overwrite. Prose/count warnings are advisory.
    """
    agent_uri = validate(agent_uri)
    near = node_id(near)
    number(gap, 0)
    if side not in {'right', 'below', 'left', 'above'}:
        raise ValueError('side must be right, below, left or above.')
    target = PurePosixPath(path)
    if not path.startswith('/') or str(target) != path or '..' in target.parts or path == '/':
        raise ValueError('Use a canonical absolute native document title path.')
    with connect(url, headers) as client:
        call(client, '/api/sqlite/flushTransaction')
        anchor = document(client, near)
        if notebook != anchor['box'] or target.parent != PurePosixPath(anchor['hpath']).parent:
            raise ValueError('Creation path must share the anchor notebook and native parent.')
        peers = siblings(client, anchor)
        if any(doc['hpath'] == path for doc in peers):
            raise ValueError('Document already exists; use note-write to edit it.')
        obstacles = [read_rect(client, doc['id']) for doc in peers]
        rect = beside((60, 60), read_rect(client, near), obstacles, side, gap)
        reply = request(client, '/api/filetree/createDocWithMd', notebook=notebook, path=path, markdown=markdown)
        id = reply['data']
        output = {'native': reply, 'id': id, 'write_applied': True, 'warnings': [], 'tagged': []}
        geometry, failed = apply(client, {id: rect})
        output.update(geometry)
        try:
            blocks = snapshot(client, id)
            output['warnings'].extend(warnings(id, blocks, block_limit))
            for block in sorted({id, *blocks}):
                if propose(client, block, agent_uri=agent_uri):
                    output['tagged'].append(block)
        except NATIVE_ERRORS as error:
            failed = True
            output['warnings'].append({'kind': 'inspection', 'error': str(error)})
        return output, failed
