"""Forward native writes unchanged, then annotate only affected surviving blocks."""
import re

from .native import (
    BLOCK_ID,
    NATIVE_ERRORS,
    NativeError,
    attributes,
    call,
    connect,
    propose,
    text_of,
)
from .prose import Blocks, warnings


async def root_of(session, id, scope):
    trail = text_of(await call(session, 'block', action='breadcrumb', id=id, **scope))
    match = re.search(r'^NodeDocument/[^\n]*\((' + BLOCK_ID + r')\)$', trail, re.MULTILINE)
    if not match:
        raise NativeError('Native breadcrumb did not identify the owning document.')
    return match[1]


async def snapshot(session, id, scope):
    return Blocks(text_of(await call(session, 'block', action='dom', id=id, **scope))).blocks


def descendants(blocks, target):
    result = {target}
    for id, block in blocks.items():
        parent = block['parent']
        while parent in blocks and parent != target:
            parent = blocks[parent]['parent']
        if parent == target:
            result.add(id)
    return result


async def note_write(url, tool, arguments, block_limit=20, headers=None):
    """Wrap document.create and block.insert/append/prepend/update unchanged; native tools own validation.

    Counts cover document prose (100 words or CJK characters) and body blocks,
    excluding code/OpenUI. block_limit <= 0 disables the block-count warning.
    Native tools own validation. Inspect native state before retrying partial writes.
    """
    async with connect(url, headers) as session:
        action = arguments.get('action')
        # Route annotations, not validation: native tools still accept/reject the arguments.
        if tool not in {'block', 'document'} or action not in {'create', 'insert', 'append', 'prepend', 'update'}:
            reply = await session.call_tool(tool, arguments)
            return {'native': reply.model_dump(mode='json', by_alias=True, exclude_none=True)}, reply.is_error
        scope = {key: arguments[key] for key in ('notebook',) if key in arguments}
        before, notices = {}, []
        for key in ('id', 'parentID', 'previousID', 'nextID'):
            if arguments.get(key):
                try:
                    root = await root_of(session, arguments[key], scope)
                    if root not in before:
                        before[root] = await snapshot(session, root, scope)
                except NATIVE_ERRORS as error:
                    notices.append({'kind': 'inspection', 'stage': 'before', 'error': str(error)})
        saved = {}
        if tool == 'block' and arguments.get('action') == 'update' and arguments.get('id'):
            existing = {id: block for blocks in before.values() for id, block in blocks.items()}
            for id in sorted(descendants(existing, arguments['id'])):
                try:
                    saved[id] = attributes(await call(session, 'attr', action='get', id=id))
                except NATIVE_ERRORS as error:
                    # Do not risk dropping user metadata when the pre-read failed.
                    return {'error': str(error), 'write_applied': False}, True
        reply = await session.call_tool(tool, arguments)
        output = {'native': reply.model_dump(mode='json', by_alias=True, exclude_none=True), 'warnings': notices}
        if reply.is_error:
            return output, True
        output.update(write_applied=True, touched=[], tagged=[])
        roots = set(before)
        if tool == 'document' and action == 'create':
            match = re.search(r'^document created: (' + BLOCK_ID + ')', text_of(reply))
            if match:
                roots.add(match[1])
                output['touched'].append(match[1])
            else:
                notices.append({'kind': 'inspection', 'error': 'Native result did not identify the new document.'})
        failed = bool(notices)
        for root in sorted(roots):
            try:
                after = await snapshot(session, root, scope)
                touched = set(after) - set(before.get(root, {}))
                target = arguments.get('id')
                if target in after or target == root:
                    touched.add(target)
                    # A native container replacement can retain existing child IDs.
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
                if await propose(session, id, saved.get(id)):
                    output['tagged'].append(id)
            except NATIVE_ERRORS as error:
                failed = True
                notices.append({'kind': 'bookmark', 'id': id, 'error': str(error)})
        return output, failed
