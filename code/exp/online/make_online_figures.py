"""Figures of the online orchestration campaign.

Layout rule for every panel: the legend is placed outside the plotting area
(above or below the axes) and the tick labels are never clipped, so no caption or
legend overlaps a curve or a number.
"""
import json
import os

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch

ROOT = os.getcwd()
OUT = os.path.join(ROOT, 'code', 'exp', 'out')
FIG = os.path.join(ROOT, 'paper', 'figures_v9')
os.makedirs(FIG, exist_ok=True)

plt.rcParams.update({
    'font.size': 15, 'axes.titlesize': 16, 'axes.labelsize': 16,
    'xtick.labelsize': 14, 'ytick.labelsize': 14, 'legend.fontsize': 13,
    'figure.titlesize': 18, 'axes.linewidth': 1.1,
    'savefig.dpi': 300, 'savefig.bbox': 'tight', 'font.family': 'DejaVu Sans',
})
BLUE, ORANGE, GREEN, RED, GREY, PURPLE = (
    '#2b6cb0', '#c05621', '#2f855a', '#c53030', '#718096', '#6b46c1')


def load(name):
    with open(os.path.join(OUT, name), encoding='utf-8') as f:
        return json.load(f)


def save(fig, name):
    fig.savefig(os.path.join(FIG, name))
    plt.close(fig)
    print('wrote', name)


# ----------------------------------------------------------------------
# Figure 19: what a reconfiguration is — the graph before and after
# ----------------------------------------------------------------------
def fig_graph():
    fig, axes = plt.subplots(1, 3, figsize=(18, 6.2))

    def draw(ax, title, checks=(), promoted=(), resequenced=False):
        nodes = [
            ('design', 0.5, 0.95, 'L0'), ('geometry', 0.5, 0.80, 'L0'),
            ('structure', 0.5, 0.65, 'L2' if 'structure' in promoted else 'L1'),
            ('mesh', 0.5, 0.50, 'L2'), ('aero', 0.5, 0.35, 'L2' if 'aero' in promoted else 'L1'),
            ('propulsion', 0.5, 0.20, 'L1'), ('gnc', 0.5, 0.07, 'L1'),
        ]
        y = {n[0]: n[2] for n in nodes}
        for name, x, yy, lvl in nodes:
            colour = GREEN if lvl == 'L2' else '#e2e8f0'
            box = FancyBboxPatch((x - 0.20, yy - 0.035), 0.40, 0.07,
                                 boxstyle='round,pad=0.008', linewidth=1.4,
                                 edgecolor='k', facecolor=colour)
            ax.add_patch(box)
            ax.text(x, yy, f'{name} ({lvl})', ha='center', va='center',
                    fontsize=13, fontweight='bold' if lvl == 'L2' else 'normal')
        order = ['design', 'geometry', 'structure', 'mesh', 'aero', 'propulsion', 'gnc']
        for a, b in zip(order[:-1], order[1:]):
            ax.add_patch(FancyArrowPatch((0.5, y[a] - 0.035), (0.5, y[b] + 0.035),
                                         arrowstyle='-|>', mutation_scale=16, lw=1.5, color='k'))
        # the cross links of the shared bus
        for a, b in (('structure', 'gnc'), ('aero', 'gnc'), ('propulsion', 'gnc')):
            ax.add_patch(FancyArrowPatch((0.72, y[a]), (0.80, y[b]),
                                         arrowstyle='-|>', mutation_scale=12, lw=1.0,
                                         color=GREY, linestyle='--',
                                         connectionstyle='arc3,rad=-0.25'))
        if checks:
            for name in checks:
                ax.add_patch(FancyBboxPatch((0.04, y['aero'] - 0.025), 0.17, 0.05,
                                            boxstyle='round,pad=0.006', linewidth=1.3,
                                            edgecolor=RED, facecolor='#fed7d7'))
                ax.text(0.125, y['aero'], 'check', ha='center', va='center',
                        fontsize=12, color=RED)
                ax.add_patch(FancyArrowPatch((0.21, y['aero']), (0.30, y['aero']),
                                             arrowstyle='-|>', mutation_scale=12, lw=1.2, color=RED))
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1.02)
        ax.axis('off')
        ax.set_title(title, pad=10)

    draw(axes[0], '(a) Topology at the start\nall units at the table fidelity')
    draw(axes[1], '(b) After the promotions\naero and structure at the solver fidelity',
         promoted=('aero', 'structure'))
    draw(axes[2], '(c) After the check patch\na validity gate ahead of the aero unit',
         checks=('aero',), promoted=('aero',))

    fig.suptitle('What a reconfiguration changes: the executed graph, not a label', y=1.0)
    fig.tight_layout()
    # fig19_graph.png is the topology figure supplied for the paper; the script keeps the\n    # matplotlib version under a working name so that a re-run cannot overwrite it\n    save(fig, 'fig19_graph_matplotlib.png')


# ----------------------------------------------------------------------
# Figure 20: cost and quality of the two arms
# ----------------------------------------------------------------------
def fig_arms():
    d = load('e10_online.json')
    A = d['arms'][0]
    C = d['arms'][1]
    fig, axes = plt.subplots(1, 3, figsize=(18, 6.0))

    ax = axes[0]
    labels = ['A fixed\nworkflow', 'C orchestrated']
    budget = [A['budgetSpent'], C['budgetSpent']]
    solver = [A['solverCalls'], C['solverCalls']]
    x = np.arange(2)
    ax.bar(x - 0.19, budget, 0.38, color=BLUE, edgecolor='k', lw=0.8,
           label='budget (L1-equivalents)')
    for i, v in enumerate(budget):
        ax.text(i - 0.19, v * 1.02, f'{v:.0f}', ha='center', va='bottom', fontsize=13)
    ax.set_yscale('log')
    ax.set_ylabel('budget consumed (L1-eq, log scale)')
    ax.set_xticks(x)
    ax.set_xticklabels(labels)
    ax2 = ax.twinx()
    ax2.bar(x + 0.19, solver, 0.38, color=ORANGE, edgecolor='k', lw=0.8,
            label='solver executions')
    for i, v in enumerate(solver):
        ax2.text(i + 0.19, max(v, 0.06) * 1.05, f'{v}', ha='center', va='bottom', fontsize=13)
    ax2.set_ylabel('real solver executions', color=ORANGE)
    ax2.set_ylim(0, max(4, max(solver) * 1.5))
    ax2.tick_params(axis='y', labelcolor=ORANGE)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc='upper center', bbox_to_anchor=(0.5, -0.16),
              ncol=2, frameon=False)
    ax.set_title('(a) What the campaign paid')

    ax = axes[1]
    passRate = [100 * A['passRate'], 100 * C['passRate']]
    med = [A['medianMiss'], C['medianMiss']]
    ax.bar(x, passRate, 0.5, color=[GREY, BLUE], edgecolor='k', lw=0.8)
    for i, v in enumerate(passRate):
        ax.text(i, v + 1, f'{v:.1f} %', ha='center', fontsize=13)
    ax.axhline(59.2, color=RED, ls=':', lw=2, label='baseline design')
    ax.set_ylim(0, 100)
    ax.set_xticks(x)
    ax.set_xticklabels(labels)
    ax.set_ylabel('pass rate over 49 judged conditions (%)')
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.16), frameon=False)
    ax.set_title('(b) Design quality')

    ax = axes[2]
    ax.bar(x - 0.19, med, 0.38, color=[GREY, BLUE], edgecolor='k', lw=0.8,
           label='median miss')
    p90 = [A['p90Miss'], C['p90Miss']]
    ax.bar(x + 0.19, p90, 0.38, color=[GREY, ORANGE], edgecolor='k', lw=0.8,
           hatch='//', label='90th percentile')
    for i, (m, p) in enumerate(zip(med, p90)):
        ax.text(i - 0.19, m + 0.02, f'{m:.2f}', ha='center', fontsize=13)
        ax.text(i + 0.19, p + 0.02, f'{p:.2f}', ha='center', fontsize=13)
    ax.set_xticks(x)
    ax.set_xticklabels(labels)
    ax.set_ylabel('miss distance (m)')
    ax.set_ylim(0, max(p90) * 1.25)
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.16), ncol=2, frameon=False)
    ax.set_title('(c) Dispersion')

    fig.suptitle('Two orchestration policies over the same 53 conditions', y=1.02)
    fig.tight_layout()
    save(fig, 'fig20_arms.png')


# ----------------------------------------------------------------------
# Figure 21: the decisions, condition by condition
# ----------------------------------------------------------------------
def fig_decisions():
    d = load('e10_online.json')
    A = d['arms'][0]
    C = d['arms'][1]
    rows = C['rows']
    order = sorted(rows, key=lambda r: (r['group'], r['id']))
    ids = [r['id'] for r in order]
    group = [r['group'] for r in order]
    passA = {r['id']: r['feasible'] for r in A['rows']}
    passC = {r['id']: r['feasible'] for r in order}
    patched = {p['condition']: p['production'] for p in C['patches']}

    fig, axes = plt.subplots(1, 2, figsize=(18.5, 5.8),
                             gridspec_kw={'width_ratios': [1.9, 1]})

    ax = axes[0]
    n = len(ids)
    grid = np.zeros((3, n))
    for i, cid in enumerate(ids):
        grid[0, i] = 1 if passA.get(cid) else 0
        grid[1, i] = 1 if passC.get(cid) else 0
        grid[2, i] = 2 if cid in patched else 3
    from matplotlib.colors import ListedColormap
    cmap = ListedColormap(['#c53030', '#68d391', '#f6ad55', '#ffffff'])
    ax.imshow(grid, aspect='auto', cmap=cmap, vmin=-0.5, vmax=3.5,
              interpolation='nearest', extent=(-0.5, n - 0.5, 2.5, -0.5))
    ax.set_yticks([0, 1, 2])
    ax.set_yticklabels(['arm A\nfixed workflow', 'arm C\norchestrated', 'reconfigured'],
                       fontsize=13)
    ax.set_ylim(2.6, -0.6)
    # group separators and letters
    starts = []
    for i, g in enumerate(group):
        if i == 0 or group[i - 1] != g:
            starts.append((i, g))
    for k, (i, g) in enumerate(starts):
        if i > 0:
            ax.axvline(i - 0.5, color='k', lw=0.9, ls=':')
        end = starts[k + 1][0] if k + 1 < len(starts) else n
        ax.text((i + end - 1) / 2, 1.015, g, ha='center', va='bottom', fontsize=13,
                transform=ax.get_xaxis_transform())
    ax.set_xlabel('condition index, grouped as in Table 6 (F is registered, not judged)')
    ax.set_xticks([0, 10, 20, 30, 40, 50])
    ax.set_title('(a) Outcome of every condition, arm A above arm C', pad=22)
    ax.legend(handles=[plt.Line2D([], [], marker='s', ls='', ms=12, color='#68d391', mec='k',
                                  label='pass'),
                       plt.Line2D([], [], marker='s', ls='', ms=12, color='#c53030', mec='k',
                                  label='fail'),
                       plt.Line2D([], [], marker='s', ls='', ms=12, color='#f6ad55', mec='k',
                                  label='reconfigured')],
              loc='upper center', bbox_to_anchor=(0.5, -0.20), ncol=3, frameon=False)

    ax = axes[1]
    kinds = {}
    for p in C['patches']:
        kinds[p['production']] = kinds.get(p['production'], 0) + 1
    names = list(kinds)
    vals = [kinds[k] for k in names]
    ax.barh(names, vals, color=[ORANGE if k == 'insert-check' else BLUE for k in names],
            edgecolor='k', lw=0.8, height=0.55)
    for i, v in enumerate(vals):
        ax.text(v + 0.2, i, str(v), va='center', fontsize=14)
    ax.set_xlabel('number of reconfigurations in the campaign')
    ax.set_xlim(0, max(vals) + 2.2)
    ax.set_title('(b) Which productions were applied')

    fig.suptitle('The campaign, decision by decision: 13 reconfigurations over 70 search steps', y=1.02)
    fig.tight_layout()
    save(fig, 'fig21_decisions.png')


# ----------------------------------------------------------------------
# Figure 22: what the solver call changed
# ----------------------------------------------------------------------
def fig_effect():
    d = load('e10_online.json')
    C = d['arms'][1]
    patches = [p for p in C['patches'] if p.get('solverCalls', 0) > 0]
    fig, axes = plt.subplots(1, 2, figsize=(16, 5.8))

    ax = axes[0]
    names = [f"{p['condition']}\n{p['production']}" for p in patches] or ['no solver call']
    before = [p['missBefore'] for p in patches] or [0]
    after = [p['missAfter'] for p in patches] or [0]
    x = np.arange(len(names))
    ax.bar(x - 0.19, before, 0.38, color=GREY, edgecolor='k', lw=0.8, label='before the patch')
    ax.bar(x + 0.19, after, 0.38, color=BLUE, edgecolor='k', lw=0.8, label='after the patch')
    for i, (b, a) in enumerate(zip(before, after)):
        ax.text(i - 0.19, b + 0.01, f'{b:.3f}', ha='center', va='bottom', fontsize=12)
        ax.text(i + 0.19, a + 0.01, f'{a:.3f}', ha='center', va='bottom', fontsize=12)
    ax.set_xticks(x)
    ax.set_xticklabels(names, fontsize=12)
    ax.set_ylabel('miss distance at the validating case (m)')
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.14), ncol=2, frameon=False)
    ax.set_title('(a) Effect of the solver-backed evaluation')

    ax = axes[1]
    log = C['log']
    steps = [l['step'] for l in log]
    ax.plot(steps, [l['cost'] for l in log], lw=2.4, color=BLUE, label='budget consumed')
    ax.set_xlabel('search step')
    ax.set_ylabel('cumulative budget (L1-eq)')
    ax.grid(alpha=0.3)
    ax2 = ax.twinx()
    ax2.plot(steps, [l['miss'] for l in log], lw=2.0, color=ORANGE, ls='--',
             label='miss distance')
    ax2.set_ylabel('miss distance at the incumbent (m)', color=ORANGE)
    ax2.tick_params(axis='y', labelcolor=ORANGE)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc='upper center', bbox_to_anchor=(0.5, -0.14),
              ncol=2, frameon=False)
    ax.set_title('(b) Budget and dispersion along the campaign')

    fig.suptitle('The price and the effect of a solver-backed evaluation', y=1.02)
    fig.tight_layout()
    save(fig, 'fig22_effect.png')


if __name__ == '__main__':
    fig_graph()
    fig_arms()
    fig_decisions()
    fig_effect()
