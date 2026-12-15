"""Export the SysML architecture model as data the rest of the chain can consume.

The `.gaphor` file is Gaphor's XML serialisation: every model element is a child of the
root `model` and its attributes are `val` children (for scalars) or `ref` children (for
cross references). This walks it and writes the requirements, the blocks with their
ports, the derive relations and the constraint blocks to a JSON file, which is the
"export data" step of the online chain.

Output: sysml/architecture.json
"""
import json
import os
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'missile_architecture.gaphor')
OUT = os.path.join(HERE, 'architecture.json')
NS = '{https://gaphor.org/model}'


def text_of(el, tag):
    """Gaphor nests the value one level down: <tag><val>text</val></tag>."""
    child = el.find(NS + tag)
    if child is None:
        return None
    val = child.find(NS + 'val')
    if val is not None and val.text:
        return val.text.strip()
    return (child.text or '').strip() or None


def refs_of(el, tag):
    """A relation is <tag><ref refid="..."/></tag>, possibly inside a reflist."""
    out = []
    for child in el.findall(NS + tag):
        for ref in child.iter(NS + 'ref'):
            rid = ref.get('refid')
            if rid:
                out.append(rid)
        if child.text and child.text.strip():
            out.append(child.text.strip())
    return out


def index(model):
    """Every element by id, with its kind and its owning package."""
    elements = {}
    for el in model:
        kind = el.tag.split('}')[-1]
        if kind.endswith('Item') or kind in ('presentation', 'matrix', 'diagram',
                                             'top-left', 'width', 'height', 'subject'):
            continue
        elements[el.get('id')] = {'kind': kind, 'el': el}
    return elements


def main():
    tree = ET.parse(SRC)
    model = list(tree.getroot())[0]
    elements = index(model)

    requirements = []
    for eid, item in elements.items():
        if item['kind'] != 'Requirement':
            continue
        el = item['el']
        requirements.append({
            'id': text_of(el, 'externalId') or text_of(el, 'name') or eid,
            'name': text_of(el, 'name'),
            'text': text_of(el, 'text'),
            'derived': [],
        })

    # DeriveReqt relations point from the derived requirement to the source one
    by_id = {r['id']: r for r in requirements}
    for eid, item in elements.items():
        if item['kind'] != 'DeriveReqt':
            continue
        el = item['el']
        client = refs_of(el, 'client')
        supplier = refs_of(el, 'supplier')
        for c in client:
            for s in supplier:
                src = by_id.get(text_of(elements[s]['el'], 'externalId')) if s in elements else None
                dst = by_id.get(text_of(elements[c]['el'], 'externalId')) if c in elements else None
                if src and dst:
                    src['derived'].append(dst['id'])

    blocks = []
    for eid, item in elements.items():
        if item['kind'] != 'Block':
            continue
        el = item['el']
        blocks.append({
            'id': eid,
            'name': text_of(el, 'name'),
            'properties': [],
        })
    block_by_id = {b['id']: b for b in blocks}
    for eid, item in elements.items():
        if item['kind'] != 'Property':
            continue
        el = item['el']
        owner = refs_of(el, 'class_') or refs_of(el, 'owningClass')
        name = text_of(el, 'name')
        for o in owner:
            if o in block_by_id and name:
                block_by_id[o]['properties'].append(name)

    constraints = []
    for eid, item in elements.items():
        if item['kind'] != 'ConstraintBlock':
            continue
        el = item['el']
        constraints.append({
            'id': eid,
            'name': text_of(el, 'name'),
            'constraints': text_of(el, 'text') or text_of(el, 'constraints'),
        })

    doc = {
        'source': os.path.basename(SRC),
        'gaphor': tree.getroot().get('gaphor-version'),
        'requirements': requirements,
        'blocks': blocks,
        'constraints': constraints,
        'counts': {
            'requirements': len(requirements),
            'blocks': len(blocks),
            'constraintBlocks': len(constraints),
        },
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
    print(json.dumps(doc['counts']))
    for r in requirements:
        print(f"  {r['id']:9s} {str(r['name'])[:44]:46s} derives {r['derived']}")
    for b in blocks:
        print(f"  block {str(b['name'])[:28]:30s} props {len(b['properties'])}")
    print('wrote', OUT)


main()
