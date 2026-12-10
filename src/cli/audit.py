"""Plain visible baselines and provenance for agent-touched blocks."""
from .native import call, restore

BEFORE = 'custom-ontology-before-agent'
NEW = '__NEW__'


def capture(client, ids, blocks):
    text = '\n'.join(block['visible'] for block in blocks.values() if block['parent'] is None)
    return {id: {'attrs': call(client, '/api/attr/getBlockAttrs', id=id),
                 'text': blocks[id]['visible'] if id in blocks else text} for id in sorted(ids)}


def stamp(client, id, source, record=None):
    attrs = record['attrs'] if record else {}
    before = attrs.get(BEFORE) or (record['text'] if record else NEW)
    restore(client, id, attrs, **{BEFORE: before.replace('\n', '_esc_newline_'), 'custom-agent-uri': source})
