"""Allowlisted native JSON writes with scoped metadata preservation and advisory warnings."""
from .audit import capture, stamp
from .native import NATIVE_ERRORS, call, connect, request
from .prose import Blocks, warnings
from .provenance import validate

WRITES = {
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


def note_write(tool, arguments, block_limit=20, agent_uri=None):
    """Use native REST block fields (dataType,data,placement/id).

    Only block.insert/append/prepend/update are supported; use create-node for documents.
    Warnings cover only payload-touched leaf blocks: prose above 100 word/CJK units,
    paragraph linebreaks and block_limit (<=0 disables counts). Code counts, but is
    exempt from prose/linebreak warnings. OpenUI and structural wrappers do not count.
    """
    action = arguments.get('action') if isinstance(arguments, dict) else None
    if not isinstance(action, str) or (tool, action) not in WRITES:
        return {'error': 'unsupported-operation', 'tool': tool, 'action': action, 'write_applied': False}, True
    agent_uri = validate(agent_uri)
    payload = {key: value for key, value in arguments.items() if key != 'action'}
    with connect() as client:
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
        if notices:
            return {'warnings': notices, 'write_applied': False}, True
        try:
            saved = {}
            if action == 'update' and payload.get('id'):
                for blocks in before.values():
                    target = payload['id']
                    saved.update(capture(client, descendants(blocks, target), blocks))
        except NATIVE_ERRORS as error:
            return {'error': str(error), 'write_applied': False}, True
        reply = request(client, WRITES[tool, action], **payload)
        output = {'native': reply, 'warnings': notices, 'write_applied': True, 'touched': [], 'tagged': []}
        roots = set(before)
        failed = bool(notices)
        for root in sorted(roots):
            try:
                after = snapshot(client, root)
                touched = set(after) - set(before.get(root, {}))
                target = payload.get('id')
                if action == 'update' and (target in after or target == root):
                    touched.add(target)
                    touched.update(descendants(after, target))
                output['touched'].extend(sorted(touched))
                notices.extend(warnings(root, {id: after[id] for id in after if id in touched}, block_limit))
            except NATIVE_ERRORS as error:
                failed = True
                notices.append({'kind': 'inspection', 'stage': 'after', 'document': root, 'error': str(error)})
        output['touched'] = sorted(set(output['touched']))
        for id in output['touched']:
            try:
                stamp(client, id, agent_uri, saved.get(id))
                output['tagged'].append(id)
            except NATIVE_ERRORS as error:
                failed = True
                notices.append({'kind': 'audit', 'id': id, 'error': str(error)})
        return output, failed
