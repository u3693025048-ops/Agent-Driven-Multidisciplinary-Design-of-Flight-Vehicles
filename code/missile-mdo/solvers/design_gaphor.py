"""Design unit engine: read the Gaphor SysML model and publish the parameter table.

Started by the Host plugin with argv[1] = work directory. Input `job.json`
carries `gaphorPath`; the script writes `result.json` with the requirement tree,
the constraint criteria and the block architecture the model declares.
"""
import json
import os
import sys
import traceback
import xml.etree.ElementTree as ET

WORK = sys.argv[1]
NS = {'g': 'https://gaphor.org/model'}


def load():
    with open(os.path.join(WORK, 'job.json'), 'r', encoding='utf-8') as handle:
        return json.load(handle)


def save(payload):
    with open(os.path.join(WORK, 'result.json'), 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)


def local(tag):
    return tag.rsplit('}', 1)[-1]


def text_of(element, child):
    for node in element:
        if local(node.tag) == child:
            for value in node:
                if local(value.tag) == 'val':
                    return (value.text or '').strip()
    return ''


def collect(root, kind):
    out = []
    for element in root.iter():
        if local(element.tag) != kind:
            continue
        record = {'name': text_of(element, 'name'), 'id': element.get('id', '')}
        if kind == 'Requirement':
            record['text'] = text_of(element, 'text')
        out.append(record)
    return out


def split_constraint(name):
    """A constraint block name is rendered as 'title\\n{expression}\\nparams: a, b'."""
    lines = [line.strip() for line in name.split('\n') if line.strip()]
    title = lines[0] if lines else ''
    expression = ''
    params = []
    for line in lines[1:]:
        if line.lower().startswith('params:'):
            params = [p.strip() for p in line.split(':', 1)[1].split(',') if p.strip()]
        else:
            expression = line
    return title, expression, params


def main():
    job = load()
    path = job.get('gaphorPath')
    if not path or not os.path.exists(path):
        save({'error': 'gaphor model not found at %r' % (path,)})
        return
    tree = ET.parse(path)
    root = tree.getroot()

    blocks = collect(root, 'Block')
    requirements = collect(root, 'Requirement')
    raw = collect(root, 'ConstraintBlock')
    constraints = []
    for item in raw:
        title, expression, params = split_constraint(item['name'])
        constraints.append({
            'id': item['id'], 'title': title, 'expression': expression, 'params': params,
        })
    properties = collect(root, 'Property')

    save({
        'source': os.path.basename(path),
        'gaphorVersion': root.get('gaphor-version', ''),
        'blocks': [b['name'] for b in blocks if b['name']],
        'requirements': requirements,
        'constraints': constraints,
        'propertyCount': len(properties),
        'parameterTable': [
            {'id': item['id'], 'expression': item['expression'], 'params': item['params']}
            for item in constraints if item['expression']
        ],
        'counts': {
            'blocks': len(blocks),
            'requirements': len(requirements),
            'constraints': len(constraints),
        },
    })


try:
    main()
except Exception:  # noqa: BLE001 - the job contract is a JSON file, never a stack trace
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
