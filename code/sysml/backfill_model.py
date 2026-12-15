"""Write the measured verification results back into a copy of the SysML model.

The original `.gaphor` file is left untouched. A copy is written in which every
requirement's text carries the value the chain measured, its bound and whether it holds,
so that opening the model in Gaphor shows the verification result next to the requirement
instead of in a separate report.

Output: sysml/missile_architecture_verified.gaphor
"""
import json
import os
import shutil
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'missile_architecture.gaphor')
DST = os.path.join(HERE, 'missile_architecture_verified.gaphor')
ARCH = os.path.join(HERE, 'architecture.json')
NS = '{https://gaphor.org/model}'

MARKER = 'Verified by the integrated chain'


def load_verification():
    with open(ARCH, encoding='utf-8') as f:
        doc = json.load(f)
    out = {}
    for row in (doc.get('verification') or {}).get('requirements') or []:
        out[row['requirement']] = row
    return out


def set_text(req_el, extra):
    """Append the verification line to the requirement's text, keeping the original."""
    text_el = req_el.find(NS + 'text')
    if text_el is None:
        return False
    val = text_el.find(NS + 'val')
    if val is None:
        return False
    body = (val.text or '').strip()
    if MARKER in body:
        return True
    val.text = f'{body}\n{MARKER}: {extra}' if body else f'{MARKER}: {extra}'
    return True


def main():
    verify = load_verification()
    tree = ET.parse(SRC)
    root = tree.getroot()
    model = list(root)[0]

    updated = 0
    for req in model:
        if not req.tag.endswith('Requirement'):
            continue
        ext = req.find(NS + 'externalId')
        rid = None
        if ext is not None:
            val = ext.find(NS + 'val')
            rid = (val.text or '').strip() if val is not None else None
        row = verify.get(rid)
        if not row:
            continue
        measured = row.get('measured')
        if measured is None:
            continue
        extra = (f'{row["constraint"]} = {measured:.6g}, bound {row["bound"]}, '
                 f'status {row["status"]}')
        if set_text(req, extra):
            updated += 1

    tree.write(DST, encoding='utf-8', xml_declaration=True)
    # validate that the copy still parses and has the same element count
    a = ET.parse(SRC).getroot()
    b = ET.parse(DST).getroot()
    same = len(list(a.iter())) == len(list(b.iter()))
    print(f'requirements annotated: {updated}')
    print(f'element count preserved: {same}')
    print('wrote', DST)


main()
