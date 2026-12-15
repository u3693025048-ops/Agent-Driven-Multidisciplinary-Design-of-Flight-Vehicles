"""Redraw Figure 18 from the stage-9 optimisation record.

Panel (b) carried its legend over the curves; the legend now sits under the axes in four columns so it
cannot overlap them.
"""
import json

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

SRC = 'code/exp/out/e2_optimize.json'
OUT = 'paper/figures_v11/fig_opt.png'

plt.rcParams.update({
    'font.family': 'serif', 'font.serif': ['Times New Roman', 'DejaVu Serif'], 'font.size': 7.5,
    'axes.linewidth': 0.7, 'xtick.direction': 'in', 'ytick.direction': 'in', 'figure.dpi': 300,
})


def main():
    d = json.load(open(SRC, encoding='utf-8'))
    hist = d['history']
    steps = [h['step'] for h in hist]
    f = [h['f'] for h in hist]
    g = [np.max(np.abs(np.asarray(h['g'], dtype=float))) if isinstance(h['g'], list) else float(h['g'])
         for h in hist]
    cep = [h['cep'] for h in hist]
    miss = [h['miss'] for h in hist]
    names = hist[0]['x'] if isinstance(hist[0]['x'], list) else list(hist[0]['x'])
    X = np.array([[h['x'][k] if isinstance(h['x'], dict) else 0.0 for k in names] for h in hist],
                 dtype=float)
    # plot the change from the starting design: six of the eight variables never move, and plotting
    # their absolute value stacks them on the axis where they hide the two that do move
    span = np.where(X.max(axis=0) - X.min(axis=0) > 1e-12, X.max(axis=0) - X.min(axis=0), 1.0)
    Xn = (X - X[0, :]) / span

    fig, ax = plt.subplots(1, 3, figsize=(7.2, 2.7))

    ax[0].plot(steps, f, 'o-', ms=3.0, lw=0.9, color='#1b3d6d', label='propellant mass')
    ax[0].set_xlabel('Outer SQP step')
    ax[0].set_ylabel('Propellant mass (kg)')
    axb = ax[0].twinx()
    axb.plot(steps, g, 's--', ms=2.6, lw=0.8, color='#a33', label='worst $g_k$')
    axb.set_ylabel('Worst constraint', color='#a33')
    axb.tick_params(axis='y', colors='#a33')
    ax[0].set_title('(a) objective and feasibility', fontsize=7.5)

    for k, name in enumerate(names):
        ax[1].plot(steps, Xn[:, k], lw=0.9, label=name)
    ax[1].set_xlabel('Outer SQP step')
    ax[1].set_ylabel('Change from the start (fraction of range)')
    ax[1].set_ylim(-1.05, 1.05)
    ax[1].legend(ncol=4, fontsize=5.6, frameon=False, loc='upper center',
                 bbox_to_anchor=(0.5, -0.30), columnspacing=0.9, handlelength=1.4)
    ax[1].set_title('(b) eight design variables', fontsize=7.5)

    ax[2].plot(steps, cep, 'o-', ms=3.0, lw=0.9, color='#2f6d9e', label='CEP (m)')
    ax[2].plot(steps, miss, 's--', ms=2.6, lw=0.8, color='#6a4c93', label='miss distance (m)')
    ax[2].axhline(3.0, color='#a33', ls=':', lw=0.8)
    ax[2].text(steps[0] + 0.5, 2.80, 'spec 3.0 m', fontsize=5.8, color='#a33')
    ax[2].set_xlabel('Outer SQP step')
    ax[2].set_ylabel('Metres')
    ax[2].legend(fontsize=6.0, frameon=False)
    ax[2].set_title('(c) accuracy indices', fontsize=7.5)

    fig.suptitle('Guidance-accuracy optimisation with the stage-9 plugin: %d chain evaluations, '
                 '%d OpenMDAO calls' % (d['chainEvaluations'], len(steps) - 1),
                 fontsize=7.5, y=1.04)
    fig.tight_layout()
    fig.savefig(OUT, bbox_inches='tight')
    print('wrote', OUT, 'steps', len(steps))


main()
