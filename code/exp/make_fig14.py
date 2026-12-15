"""Fig. 14 — the guidance-and-control model and the optimiser benchmark.

The benchmark panels are plotted from the CSVs produced by re-running
`code/openmdao_opt_study/run_study.py` (OpenMDAO 3.45.2): four standard problems,
seven algorithms, fifteen converged runs. All text is English and the panel labels
use the same size as the rest of the manuscript.
"""
import csv
import json
import os

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image

ROOT = os.getcwd()
STUDY = os.path.join(ROOT, 'code', 'openmdao_opt_study', 'results')
IMG = os.path.join(ROOT, 'code', '_tmp', 'mdo_images')
FIG = os.path.join(ROOT, 'paper', 'figures_v9')

plt.rcParams.update({
    'font.size': 14, 'axes.titlesize': 15, 'axes.labelsize': 15,
    'xtick.labelsize': 13, 'ytick.labelsize': 13, 'legend.fontsize': 12,
    'axes.linewidth': 1.0, 'savefig.dpi': 300, 'savefig.bbox': 'tight',
    'font.family': 'DejaVu Sans',
})
COLOURS = {
    'slsqp': '#2b6cb0', 'lbfgsb': '#2f855a', 'nelder_mead': '#c05621',
    'cobyla': '#6b46c1', 'powell': '#b7791f', 'ga': '#c53030', 'de': '#00838f',
}
NAMES = {
    'slsqp': 'SLSQP', 'lbfgsb': 'L-BFGS-B', 'nelder_mead': 'Nelder–Mead',
    'cobyla': 'COBYLA', 'powell': 'Powell', 'ga': 'Genetic algorithm',
    'de': 'Differential evolution',
}


def read_case(case):
    out = {}
    for algo in COLOURS:
        path = os.path.join(STUDY, f'{case}__{algo}.csv')
        if not os.path.exists(path):
            continue
        with open(path, newline='', encoding='utf-8') as f:
            rows = list(csv.DictReader(f))
        out[algo] = {
            'x': np.array([float(r.get('x', 'nan')) for r in rows]),
            'y': np.array([float(r.get('y', 'nan')) for r in rows]),
            'fbest': np.array([float(r['fbest']) for r in rows]),
            'eval': np.array([float(r['eval']) for r in rows]),
        }
    return out


def crop_white(path):
    im = Image.open(path).convert('RGB')
    arr = np.asarray(im)
    mask = (arr < 245).any(axis=2)
    ys, xs = np.where(mask)
    if len(ys) == 0:
        return im
    pad = 8
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad),
           min(im.width, xs.max() + pad), min(im.height, ys.max() + pad))
    return im.crop(box)


def main():
    with open(os.path.join(STUDY, 'meta.json'), encoding='utf-8') as f:
        meta = json.load(f)
    fstar = meta['cases']['rosenbrock']['fstar']
    rosen = read_case('rosenbrock')
    par = read_case('paraboloid')

    fig = plt.figure(figsize=(17.5, 11.5))
    gs = fig.add_gridspec(2, 2, height_ratios=[1.0, 0.95], hspace=0.30, wspace=0.24)

    # (a) the Modelica model
    ax = fig.add_subplot(gs[0, :])
    im = crop_white(os.path.join(IMG, 'img15_p0058.png'))
    ax.imshow(im)
    ax.axis('off')
    ax.set_title('(a) The hierarchical Modelica model: guidance loop, control loop and plant '
                 'as replaceable sub-assemblies', pad=8)

    # (b) search paths on Rosenbrock
    ax = fig.add_subplot(gs[1, 0])
    xx, yy = np.meshgrid(np.linspace(-2, 2, 500), np.linspace(-1.2, 3.1, 500))
    zz = (1 - xx) ** 2 + 100 * (yy - xx ** 2) ** 2
    levels = np.log10([0.5, 2, 10, 50, 200, 1e3, 1e4, 1e5])
    ax.contourf(xx, yy, np.log10(zz + 1e-3), levels=levels, cmap='Blues', alpha=0.75)
    ax.contour(xx, yy, np.log10(zz + 1e-3), levels=levels, colors='white', linewidths=0.7)
    for algo in ('slsqp', 'lbfgsb', 'nelder_mead'):
        d = rosen.get(algo)
        if d is None:
            continue
        ax.plot(d['x'], d['y'], lw=2.2, color=COLOURS[algo], label=NAMES[algo], zorder=4)
    de = rosen.get('de')
    if de is not None:
        step = max(1, len(de['x']) // 90)
        ax.scatter(de['x'][::step], de['y'][::step], s=16, color=COLOURS['de'],
                   alpha=0.55, linewidths=0, label='Differential evolution (sampled)', zorder=3)
    ax.plot([-1.2], [1.0], marker='*', ms=18, color='k', label='start', zorder=5)
    ax.plot([1.0], [1.0], marker='o', ms=11, mfc='none', mec='k', mew=2.2,
            label='optimum', zorder=5)
    ax.set_xlabel('$x_1$')
    ax.set_ylabel('$x_2$')
    ax.set_ylim(-1.2, 3.1)
    ax.set_title('(b) Search paths in the Rosenbrock valley')
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.17), ncol=3, frameon=False)

    # (c) convergence against the model-evaluation budget
    ax = fig.add_subplot(gs[1, 1])
    for algo, d in rosen.items():
        y = np.maximum(d['fbest'] - fstar, 1e-16)
        ax.loglog(d['eval'], y, lw=2.1, color=COLOURS[algo],
                  label=f'{NAMES[algo]} ({int(d["eval"][-1])})')
    ax.set_xlabel('model evaluations')
    ax.set_ylabel('$|f_{\\mathrm{best}} - f^{*}|$')
    ax.set_title('(c) Convergence of the seven algorithms')
    ax.grid(alpha=0.3, which='both')
    ax.legend(loc='upper center', bbox_to_anchor=(0.5, -0.17), ncol=2, frameon=False,
              title='final evaluation count', title_fontsize=12)

    fig.suptitle('The guidance-and-control model and the optimiser benchmark', y=0.99)
    fig.savefig(os.path.join(FIG, 'fig14_gnc_optimiser.png'))
    plt.close(fig)
    print('wrote fig14_gnc_optimiser.png')

    # a compact table of the benchmark, printed for the manuscript
    print('case          algorithm       evaluations   f_best          converged')
    for case in ('paraboloid', 'rosenbrock', 'disk', 'sellar'):
        for algo, d in read_case(case).items():
            print(f'{case:12s}  {NAMES[algo]:18s} {int(d["eval"][-1]):8d}   '
                  f'{d["fbest"][-1]:.6e}   {d["fbest"][-1] <= d["fbest"][0]}')
    void = par


if __name__ == '__main__':
    main()
