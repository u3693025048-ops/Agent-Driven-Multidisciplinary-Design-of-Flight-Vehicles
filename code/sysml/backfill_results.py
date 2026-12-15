"""Backfill the measured results into the SysML architecture model.

Two artefacts are produced:

1. `architecture.json` gains a `verification` block: every requirement of the model with
   the value the chain measured for it, its bound and whether it holds. This is the
   "results back to the model" step of the online chain, and it is what a SysML
   verification matrix carries.

2. `verification_matrix.csv`, the same content in a form that imports into Gaphor or any
   requirement tool.

The values come from the chain artefacts, not from the manuscript:
  code/exp/out/e1_conditions.json   constraint values at the baseline design
  code/exp/out/e10_online.json      the orchestration campaign
  code/om/mc_results.json           the guidance Monte Carlo (when present)
"""
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ARCH = os.path.join(HERE, 'architecture.json')
OUT_CSV = os.path.join(HERE, 'verification_matrix.csv')

# requirement id -> (constraint id, bound text, comparator)
REQ_TO_CONSTRAINT = {
    'REQ-101': ('C1', 'f1 >= 4*wc', 'ge'),
    'REQ-102': ('C2', 'deadzone <= 0.3 deg; dGM < 3 dB', 'ge'),
    'REQ-103': ('C3', 'delta_trim < 0.7*delta_max', 'le'),
    'REQ-104': ('C4', '3% <= SM <= 8%; GM >= 6 dB', 'ge'),
    'REQ-105': ('C5', 'wg/wc >= 3', 'ge'),
    'REQ-106': ('C6', 'theta_err(eps_T) < 0.5 deg', 'le'),
}


def load_json(path):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return None


def main():
    with open(ARCH, encoding='utf-8') as f:
        doc = json.load(f)

    e1 = load_json(os.path.join(ROOT, 'code', 'exp', 'out', 'e1_conditions.json'))
    e10 = (load_json(os.path.join(ROOT, 'code', 'exp', 'out', 'e10_online_v2.json'))
           or load_json(os.path.join(ROOT, 'code', 'exp', 'out', 'e10_online.json')))
    mc = load_json(os.path.join(ROOT, 'code', 'om', 'mc_results.json'))

    # constraint values at the baseline design, in the paper's units
    values = {}
    if e1:
        for c in (e1.get('rows') or []):
            if c.get('id') == 'A-15km':
                vals = c.get('value') or {}
                gs = c.get('g') or {}
                for cid in ('C1', 'C2', 'C3', 'C4', 'C5', 'C6'):
                    if cid in vals:
                        values[cid] = {'value': vals[cid], 'g': gs.get(cid)}
                break

    rows = []
    for req in doc['requirements']:
        cid, bound, cmp_ = REQ_TO_CONSTRAINT.get(req['id'], (None, '', None))
        rec = values.get(cid) or {}
        measured = rec.get('value')
        ok = None
        if measured is not None:
            # the constraint vector stores g = -margin, so the requirement holds when g <= 0
            gval = rec.get('g')
            ok = 'pass' if (gval is not None and gval <= 0) else 'fail'
        rows.append({
            'requirement': req['id'],
            'name': (req.get('name') or '').split(' ', 2)[-1],
            'constraint': cid,
            'bound': bound,
            'measured': measured,
            'status': ok,
        })

    campaign = {}
    if e10:
        arms = e10.get('arms') or []
        for a in arms:
            if a.get('arm') in ('A', 'C'):
                campaign[a['arm']] = {
                    'steps': a.get('steps'), 'passRate': a.get('passRate'),
                    'medianMiss': a.get('medianMiss'), 'budget': a.get('budgetSpent'),
                    'reconfigurations': a.get('reconfigurations'),
                    'solverCalls': a.get('solverCalls'),
                }

    doc['verification'] = {
        'source': 'chain artefacts (e1 baseline evaluation, e10 campaign)',
        'requirements': rows,
        'campaign': campaign,
        'guidanceMonteCarlo': (mc or {}).get('summary'),
    }
    with open(ARCH, 'w', encoding='utf-8') as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)

    with open(OUT_CSV, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['requirement', 'name', 'constraint', 'bound', 'measured', 'status'])
        for r in rows:
            w.writerow([r['requirement'], r['name'], r['constraint'], r['bound'],
                        r['measured'], r['status']])
    print('verification rows:', len(rows))
    for r in rows:
        print(f"  {r['requirement']:8s} {r['constraint'] or '-':3s} measured {r['measured']}")
    print('campaign:', json.dumps(campaign))
    print('wrote', ARCH, 'and', OUT_CSV)


main()
