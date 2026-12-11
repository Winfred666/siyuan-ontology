"""Plain visible baselines and provenance for agent-touched blocks."""
from .native import call, restore

BEFORE = 'custom-ontology-before-agent'
NEW = '__NEW__'


def visible(blocks, id):
    return blocks[id]['visible'] if id in blocks else '\n'.join(
        block['visible'] for block in blocks.values() if block['parent'] is None)


def capture(client, ids, blocks):
    return {id: {'attrs': call(client, '/api/attr/getBlockAttrs', id=id),
                 'text': visible(blocks, id)} for id in sorted(ids)}


def stamp(client, id, source, record=None, current=None):
    attrs = record['attrs'] if record else {}
    before = attrs.get(BEFORE) or (record['text'] if record else NEW)
    if record and before != NEW and current == before:
        before = ''
    restore(client, id, attrs, **{BEFORE: before.replace('\n', '_esc_newline_'), 'custom-agent-uri': source})
