"""Redraw the ablation figure from the campaign that was just re-run.

Figure 27 carries the price and the effect of a solver-backed evaluation: the miss at each promoted
case before and after the edit, and the cumulative budget against the incumbent miss along the
campaign. Both are read from the arm-C record of the online campaign.
"""
import json
import os

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

SRC = 'code/exp/out/e10_online.json'
OUT = 'paper/figures_v11/fig_f_ablation.png'

plt.rcParams.update({
    'font.family': 'serif', 'font.serif': ['Times New Roman', 'DejaVu Serif'], 'font.size': 8,
    'axes.linewidth': 0.7, 'xtick.direction': 'in', 'ytick.direction': 'in', 'figure.dpi': 300,
})


def main():
    d = json.load(open(SRC, encoding='utf-8'))
    arms = d['arms']
    arm_c = None
    for a in (arms.values() if isinstance(arms, dict) else arms):
        if a.get('arm') == 'C':
            arm_c = a
    if arm_c is None:
        print('arm C not found')
        return

    log = arm_c.get('log') or []
    print('arm C log entries:', len(log), 'patches:', len(arm_c.get('patches') or []))

    steps, budgets, incumbents = [], [], []
    cumulative = 0.0
    for entry in log:
        cost = entry.get('cost') or 0
        cumulative += cost
        steps.append(entry.get('step', len(steps) + 1))
        budgets.append(cumulative)
        incumbents.append(entry.get('miss', entry.get('incumbent')))

    promos = [p for p in (arm_c.get('patches') or []) if 'escalate' in str(p.get('production', ''))
              or 'replace-model' in str(p.get('production', ''))]

    fig, ax = plt.subplots(1, 2, figsize=(6.9, 2.3))

    # (a) the effect of each promotion
    labels, before, after = [], [], []
    for p in promos:
        labels.append(str(p.get('condition', p.get('case', '?'))))
        before.append(p.get('missBefore', p.get('before')))
        after.append(p.get('missAfter', p.get('after')))
    if labels and all(v is not None for v in before + after):
        x = np.arange(len(labels))
        ax[0].bar(x - 0.18, before, 0.34, label='table answer', color='#9fb6c8')
        ax[0].bar(x + 0.18, after, 0.34, label='solver answer', color='#1b3d6d')
        ax[0].set_xticks(x)
        ax[0].set_xticklabels(labels, fontsize=6.5)
        ax[0].set_ylabel('Miss distance (m)')
        ax[0].legend(fontsize=6.5, frameon=False)
    else:
        ax[0].text(0.5, 0.5, 'promotion detail not in the record', ha='center', va='center',
                   fontsize=7, transform=ax[0].transAxes)
    ax[0].set_title('(a) what a solver-backed edit buys', fontsize=8)

    # (b) the campaign as it proceeds; the per-step cost in the log is the inner search cost, not
    # the L1 spend, so the axis is the step and the spend is annotated from the arm summary
    steps = [e.get('step') for e in log]
    miss = [e.get('miss') for e in log]
    ax[1].semilogy(steps, miss, '.', ms=2.6, color='#1b3d6d')
    ax[1].axhline(5.0, color='#a33', ls='--', lw=0.8)
    ax[1].text(steps[0] + 1, 5.6, 'pass threshold 5 m', fontsize=6, color='#a33')
    ax[1].set_xlabel('Search step')
    ax[1].set_ylabel('Miss distance at the step (m)')
    ax[1].text(0.03, 0.06,
               '%.0f L1-eq spent, %d solver executions, %d reconfigurations'
               % (arm_c.get('budgetSpent', 0), arm_c.get('solverCalls', 0),
                  arm_c.get('reconfigurations', 0)),
               transform=ax[1].transAxes, fontsize=6, color='0.3')
    ax[1].set_title('(b) the campaign as it proceeds', fontsize=8)

    fig.tight_layout()
    fig.savefig(OUT, bbox_inches='tight')
    print('wrote', OUT)


main()
