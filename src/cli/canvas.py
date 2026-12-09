"""Native document selection and attribute-only canvas writes."""
import re
from pathlib import PurePosixPath

from .layout import encode, plan, rectangle
from .native import NATIVE_ERRORS, call, connect, propose


def node_id(value):
    value = value.removeprefix('siyuan://blocks/').rstrip('/')
    if not re.fullmatch(r'\d{14}-[a-z0-9]{7}', value):
        raise ValueError('A linked native document ID is required.')
    return value


def quote(value):
    return "'" + value.replace("'", "''") + "'"


def document(client, id):
    rows = call(client, '/api/query/sql', stmt=f"SELECT id,box,path,hpath FROM blocks WHERE type='d' AND id={quote(node_id(id))}")
    if not rows:
        raise ValueError('Node must be an existing native document.')
    return rows[0]


def parent(doc):
    return doc['box'], str(PurePosixPath(doc['path']).parent)


def siblings(client, doc):
    box, path = parent(doc)
    prefix = path.rstrip('/')
    return call(client, '/api/query/sql', stmt=f"SELECT id,box,path,hpath FROM blocks WHERE type='d' AND box={quote(box)} "
                f"AND path LIKE {quote(prefix + '/%')} AND path NOT LIKE {quote(prefix + '/%/%')} LIMIT -1")


def read_rect(client, id):
    return rectangle(call(client, '/api/attr/getBlockAttrs', id=id).get('custom-canvas', ''))


def apply(client, updates):
    output = {'geometry_applied': [], 'geometry': {}, 'warnings': [], 'tagged': []}
    try:
        for id, rect in updates.items():
            value = encode(rect)
            call(client, '/api/attr/setBlockAttrs', id=id, attrs={'custom-canvas': value})
            output['geometry_applied'].append(id)
            if propose(client, id):
                output['tagged'].append(id)
            output['geometry'][id] = call(client, '/api/attr/getBlockAttrs', id=id).get('custom-canvas', '')
            if rectangle(output['geometry'][id]) != rectangle(value):
                raise ValueError('Native geometry read-back differs from requested geometry.')
    except NATIVE_ERRORS as error:
        output['error'] = str(error)
        output['guidance'] = 'Read current native state before retrying; geometry may be partially applied.'
        return output, True
    return output, False


def layout(url, operation, node_ids, *, near=None, headers=None, **options):
    ids = [node_id(id) for id in node_ids]
    if not ids or len(ids) != len(set(ids)):
        raise ValueError('Select a nonempty list of distinct document IDs.')
    near = node_id(near) if near else None
    if near in ids:
        raise ValueError('Anchor must not be part of the selection.')
    with connect(url, headers) as client:
        call(client, '/api/sqlite/flushTransaction')
        docs = [document(client, id) for id in ids + ([near] if near else [])]
        if len({parent(doc) for doc in docs}) != 1:
            raise ValueError('Nodes and anchor must share the same native parent and notebook.')
        rects = [read_rect(client, id) for id in ids]
        anchor = read_rect(client, near) if near else None
        obstacles = []
        if operation in {'pack', 'stack'}:
            obstacles = [read_rect(client, doc['id']) for doc in siblings(client, docs[0]) if doc['id'] not in ids]
        result = plan(operation, rects, anchor=anchor, obstacles=obstacles, **options)
        return apply(client, dict(zip(ids, result)))
