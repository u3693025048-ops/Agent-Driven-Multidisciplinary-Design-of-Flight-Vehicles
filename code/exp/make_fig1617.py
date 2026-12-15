"""Redraw Figures 16 and 17 from the condition-level record, at publication size.

The record carries one row per judged condition with `g` (the normalised constraint value), `value`
(the raw constraint quantity), `smPct` (static margin), `maxQ`, `miss`, `phiD` and `phiZ`. The two
figures are rebuilt from those fields, with the typography the paper requires: axis labels 9 pt, tick
labels 8 pt, annotations 7 pt, legends outside the axes, 300 dpi.
"""
import json
import os

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

OUT = 'paper/figures_v15'
SRC = 'code/exp/out/e1_conditions.json'

plt.rcParams.update({
    'font.family': 'serif',
    'font.serif': ['Times New Roman', 'DejaVu Serif'],
    'font.size': 8,
    'axes.labelsize': 9,
    'xtick.labelsize': 8,
    'ytick.labelsize': 8,
    'legend.fontsize': 7.5,
    'axes.linewidth': 0.7,
    'xtick.direction': 'in',
    'ytick.direction': 'in',
    'figure.dpi': 300,
})

G_KEYS = ('C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7')


def main():
    os.makedirs(OUT, exist_ok=True)
    d = json.load(open(SRC, encoding='utf-8'))
    rows = [r for r in d['rows'] if not r.get('excluded')]
    rows.sort(key=lambda r: (r['mach'], r['altitudeKm']))
    x = list(range(len(rows)))

    # ---------- Figure 16: constraint margins and the result ----------
    fig, ax = plt.subplots(1, 2, figsize=(6.9, 2.7))

    gs = [r.get('g') or {} for r in rows]
    colours = {'C1': '#1b3d6d', 'C4': '#2f6d9e', 'C6': '#a33'}
    for key in ('C1', 'C4', 'C6'):
        vals = [float(g.get(key, 0.0)) if isinstance(g, dict) else 0.0 for g in gs]
        ax[0].plot(x, vals, '-', lw=0.8, color=colours[key], label=key)
    ax[0].axhline(0.0, color='0.45', ls='--', lw=0.8)
    ax[0].set_xlabel('Condition, sorted by Mach number')
    ax[0].set_ylabel('Normalised constraint $g$')
    ax[0].legend(frameon=False, loc='upper center', bbox_to_anchor=(0.5, -0.30), ncol=3)
    ax[0].set_title('(a) the binding margins over the pool', fontsize=8)

    misses = [r['miss'] for r in rows]
    accepted = [r['miss'] if r.get('feasible', True) else None for r in rows]
    ax[1].plot(x, misses, 'o', ms=2.4, color='#9fb6c8', label='all judged')
    ax[1].plot([i for i, v in enumerate(accepted) if v is not None],
               [v for v in accepted if v is not None], 'o', ms=2.6, color='#1b3d6d',
               label='accepted')
    ax[1].axhline(5.0, color='#a33', ls='--', lw=0.8)
    ax[1].text(0.5, 5.8, '5 m', fontsize=7, color='#a33')
    ax[1].set_yscale('log')
    ax[1].set_xlabel('Condition, sorted by Mach number')
    ax[1].set_ylabel('Closest approach (m)')
    ax[1].legend(frameon=False, loc='upper center', bbox_to_anchor=(0.5, -0.30), ncol=2)
    ax[1].set_title('(b) the miss at each condition', fontsize=8)

    fig.tight_layout()
    fig.savefig(os.path.join(OUT, 'fig16_conditions.png'), bbox_inches='tight')
    plt.close(fig)

    # ---------- Figure 17: the two envelope mechanisms ----------
    fig, ax = plt.subplots(1, 2, figsize=(6.9, 2.7))

    # maxQ is stored in pascals; the axis is in kPa
    q = [float(r.get('maxQ') or 0.0) / 1000.0 for r in rows]
    ax[0].plot(q, misses, 'o', ms=2.8, color='#1b3d6d')
    ax[0].axhline(5.0, color='#a33', ls='--', lw=0.8)
    ax[0].text(min(q) * 1.02, 5.8, '5 m', fontsize=7, color='#a33')
    ax[0].set_xlabel('Peak dynamic pressure (kPa)')
    ax[0].set_ylabel('Closest approach (m)')
    ax[0].set_yscale('log')
    ax[0].set_title('(a) the low-dynamic-pressure tail', fontsize=8)

    sm = [r.get('smPct') or 0.0 for r in rows]
    ma = [r['mach'] for r in rows]
    ax[1].plot(ma, sm, 'o', ms=2.8, color='#1b3d6d')
    ax[1].axhline(4.41, color='#a33', ls='--', lw=0.8)
    ax[1].text(min(ma) + 0.02, 4.62, 'design margin 4.41 %', fontsize=7, color='#a33')
    ax[1].set_xlabel('Mach number')
    ax[1].set_ylabel('Static margin (% of $L_{ref}$)')
    ax[1].set_title('(b) the static margin across Mach', fontsize=8)

    fig.tight_layout()
    fig.savefig(os.path.join(OUT, 'fig17_mechanisms.png'), bbox_inches='tight')
    plt.close(fig)
    print('wrote fig16 and fig17 from', len(rows), 'judged conditions')


main()
