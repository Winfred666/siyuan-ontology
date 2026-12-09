"""Allowlisted native JSON writes with scoped metadata preservation and advisory warnings."""
from .native import NATIVE_ERRORS, call, connect, propose, request
from .prose import Blocks, warnings

WRITES = {
    ('document', 'create'): '/api/filetree/createDocWithMd',
    ('block', 'insert'): '/api/block/insertBlock',
    ('block', 'append'): '/api/block/appendBlock',
    ('block', 'prepend'): '/api/block/prependBlock',
    ('block', 'update'): '/api/block/updateBlock',
}


def snapshot(client, id):
    return Blocks(call(client, '/api/block/getBlockDOM', id=id)['dom']).blocks


def descendants(blocks, target):
    result = {target}
    for id, block in blocks.items():
        parent = block['parent']
        while parent in blocks and parent != target:
            parent = blocks[parent]['parent']
        if parent == target:
            result.add(id)
    return result


def note_write(url, tool, arguments, block_limit=20, headers=None):
    """Use native REST fields: create(notebook,path,markdown), or block(dataType,data,placement/id).

    Only document.create and block.insert/append/prepend/update are supported.
    Warnings cover each prose block above 100 word/CJK units and document block counts,
    excluding code/OpenUI. block_limit <= 0 disables the document count warning.
    """
    action = arguments.get('action') if isinstance(arguments, dict) else None
    if not isinstance(action, str) or (tool, action) not in WRITES:
        return {'error': 'unsupported-operation', 'tool': tool, 'action': action, 'write_applied': False}, True
    payload = {key: value for key, value in arguments.items() if key != 'action'}
    with connect(url, headers) as client:
        before, notices = {}, []
        if tool == 'block':
            for key in ('id', 'parentID', 'previousID', 'nextID'):
                if payload.get(key):
                    try:
                        root = call(client, '/api/block/getBlockInfo', id=payload[key])['rootID']
                        if root not in before:
                            before[root] = snapshot(client, root)
                    except NATIVE_ERRORS as error:
                        notices.append({'kind': 'inspection', 'stage': 'before', 'error': str(error)})
        saved = {}
        if action == 'update' and payload.get('id'):
            existing = {id: block for blocks in before.values() for id, block in blocks.items()}
            for id in sorted(descendants(existing, payload['id'])):
                try:
                    saved[id] = call(client, '/api/attr/getBlockAttrs', id=id)
                except NATIVE_ERRORS as error:
                    return {'error': str(error), 'write_applied': False}, True
        reply = request(client, WRITES[tool, action], **payload)
        output = {'native': reply, 'warnings': notices, 'write_applied': True, 'touched': [], 'tagged': []}
        roots = set(before)
        if tool == 'document':
            roots.add(reply['data'])
            output['touched'].append(reply['data'])
        failed = bool(notices)
        for root in sorted(roots):
            try:
                after = snapshot(client, root)
                touched = set(after) - set(before.get(root, {}))
                target = payload.get('id')
                if target in after or target == root:
                    touched.add(target)
                    if action == 'update':
                        touched.update(descendants(after, target))
                output['touched'].extend(sorted(touched))
                notices.extend(warnings(root, after, block_limit))
            except NATIVE_ERRORS as error:
                failed = True
                notices.append({'kind': 'inspection', 'stage': 'after', 'document': root, 'error': str(error)})
        output['touched'] = sorted(set(output['touched']))
        for id in output['touched']:
            try:
                if propose(client, id, saved.get(id)):
                    output['tagged'].append(id)
            except NATIVE_ERRORS as error:
                failed = True
                notices.append({'kind': 'bookmark', 'id': id, 'error': str(error)})
        return output, failed
