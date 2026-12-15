"""Build every data figure of the revised manuscript from the experiment outputs.

Style: enlarged fonts, 300 dpi, no chart junk, colour-blind safe palette.
"""
import json
import os
import sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import TwoSlopeNorm, ListedColormap
from matplotlib.patches import Patch

ROOT = os.getcwd()
OUT = os.path.join(ROOT, 'code', 'exp', 'out')
FIG = os.path.join(ROOT, 'paper', 'figures_v9')
os.makedirs(FIG, exist_ok=True)

plt.rcParams.update({
    'font.size': 15,
    'axes.titlesize': 16,
    'axes.labelsize': 16,
    'xtick.labelsize': 14,
    'ytick.labelsize': 14,
    'legend.fontsize': 13,
    'figure.titlesize': 18,
    'axes.linewidth': 1.1,
    'xtick.major.width': 1.0,
    'ytick.major.width': 1.0,
    'savefig.dpi': 300,
    'savefig.bbox': 'tight',
    'font.family': 'DejaVu Sans',
})

BLUE = '#2b6cb0'
ORANGE = '#c05621'
GREEN = '#2f855a'
RED = '#c53030'
GREY = '#718096'
PURPLE = '#6b46c1'


def load(name):
    with open(os.path.join(OUT, name), 'r', encoding='utf-8') as f:
        return json.load(f)


def save(fig, name):
    path = os.path.join(FIG, name)
    fig.savefig(path)
    plt.close(fig)
    print('wrote', name)


# ----------------------------------------------------------------------
# Fig. 14  condition-level campaign at the gating fidelity
# ----------------------------------------------------------------------
def fig_conditions():
    d = load('e1_conditions.json')
    rows = d['rows']
    judged = [r for r in rows if not r['excluded']]
    ids = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']
    labels = ['C1 $f_1$ vs $\\omega_c$', 'C2 free play', 'C3 trim', 'C4 static margin',
              'C5 $\\omega_g/\\omega_c$', 'C6 misalignment']
    judged_sorted = sorted(judged, key=lambda r: (r['mach'], r['altitudeKm']))
    M = np.array([[-r['g'][k] for k in ids] for r in judged_sorted])
    machs = np.array([r['mach'] for r in judged_sorted])

    fig = plt.figure(figsize=(15.5, 11))
    gs = fig.add_gridspec(2, 2, height_ratios=[1.05, 1.0], hspace=0.34, wspace=0.26)

    ax = fig.add_subplot(gs[0, 0])
    im = ax.imshow(M.T, aspect='auto', cmap='RdYlGn', vmin=-3, vmax=3,
                   interpolation='nearest')
    ax.set_yticks(range(6))
    ax.set_yticklabels(labels)
    ax.set_xlabel('Condition index (sorted by Mach number)')
    ax.set_title('(a) Constraint margin $-g_k$ of the 49 judged conditions')
    cb = fig.colorbar(im, ax=ax, pad=0.02)
    cb.set_label('margin')
    # boundary between the subsonic block and the supersonic block
    transitions = np.where(np.diff(machs) > 0.2)[0]
    for t in transitions:
        ax.axvline(t + 0.5, color='k', lw=0.9, ls='--')

    ax = fig.add_subplot(gs[0, 1])
    weights = {'C1': 1.00, 'C2': 0.90, 'C3': 0.85, 'C4': 1.00, 'C5': 0.80, 'C6': 0.75}
    pressure = [max(weights[k] * r['phiD'][k] for r in judged) for k in ids]
    violated = [sum(1 for r in judged if r['g'][k] > 0) for k in ids]
    colours = [RED if v > 0 else BLUE for v in violated]
    bars = ax.bar(ids, pressure, color=colours, edgecolor='k', lw=0.8)
    for b, v in zip(bars, violated):
        ax.text(b.get_x() + b.get_width() / 2, b.get_height() + 0.02,
                f'{v}/49', ha='center', fontsize=13)
    ax.axhline(0.60, color=RED, ls=':', lw=2, label=r'$\theta_e=0.60$')
    ax.axhline(0.45, color=ORANGE, ls='--', lw=2, label=r'$\theta_p=0.45$')
    ax.set_ylabel(r'weighted design pressure $w_k\varphi_{d,k}$')
    ax.set_ylim(0, 1.12)
    ax.legend(loc='upper right', frameon=False)
    ax.set_title('(b) Design-side pressure; red: violated in at least one condition')

    ax = fig.add_subplot(gs[1, 0])
    groups = ['A', 'B', 'C', 'D', 'E', 'G', 'H', 'I']
    for gi, grp in enumerate(groups):
        vals = [r['miss'] for r in judged if r['group'] == grp]
        ax.scatter([gi] * len(vals), vals, s=52, color=BLUE if grp != 'I' else GREEN,
                   alpha=0.85, edgecolor='k', lw=0.5, zorder=3)
    ax.set_yscale('log')
    ax.set_xticks(range(len(groups)))
    ax.set_xticklabels(groups)
    ax.set_xlabel('Condition group')
    ax.set_ylabel('miss distance (m)')
    ax.axhspan(0.05, 1.0, color=GREEN, alpha=0.10)
    ax.text(len(groups) - 0.4, 0.09, 'tolerance band', fontsize=12, ha='right', color=GREEN)
    ax.set_title('(c) Miss distance by group (log scale; F registered, not judged)')

    ax = fig.add_subplot(gs[1, 1])
    grid = [r for r in judged if r['group'] == 'I']
    alts = sorted({r['altitudeKm'] for r in grid})
    mas = sorted({r['mach'] for r in grid})
    P = np.full((len(alts), len(mas)), np.nan)
    for r in grid:
        P[alts.index(r['altitudeKm']), mas.index(r['mach'])] = 1 if r['feasible'] else 0
    ax.imshow(P, cmap=ListedColormap(['#fc8181', '#68d391']), vmin=0, vmax=1, aspect='auto')
    for i, a in enumerate(alts):
        for j, m in enumerate(mas):
            r = [x for x in grid if x['altitudeKm'] == a and x['mach'] == m][0]
            ax.text(j, i, f'{r["miss"]:.2f}', ha='center', va='center', fontsize=12,
                    color='k')
    ax.set_xticks(range(len(mas)))
    ax.set_xticklabels([f'{m:.1f}' for m in mas])
    ax.set_yticks(range(len(alts)))
    ax.set_yticklabels([f'{a:.1f}' for a in alts])
    ax.set_xlabel('launch Mach number')
    ax.set_ylabel('launch altitude (km)')
    ax.set_title('(d) Launch grid: pass (green) / fail (red), miss in m')
    ax.legend(handles=[Patch(facecolor='#68d391', edgecolor='k', label='all six constraints met'),
                       Patch(facecolor='#fc8181', edgecolor='k', label='constraint violated')],
              loc='upper center', bbox_to_anchor=(0.5, -0.20), ncol=2, frameon=False)

    fig.suptitle('Condition-level evaluation of the integrated chain: 53 conditions at the gating fidelity', y=0.995)
    save(fig, 'fig15_conditions.png')


# ----------------------------------------------------------------------
# Fig. 15  the two failure mechanisms
# ----------------------------------------------------------------------
def fig_mechanisms():
    d = load('e1_conditions.json')
    judged = [r for r in d['rows'] if not r['excluded']]

    fig, axes = plt.subplots(1, 3, figsize=(16.5, 5.2))

    ax = axes[0]
    q = np.array([r['maxQ'] / 1000 for r in judged])
    dev = np.array([r['value']['C6'] for r in judged])
    bad = np.array([r['g']['C6'] > 0 for r in judged])
    ax.scatter(q[~bad], dev[~bad], s=64, color=BLUE, edgecolor='k', lw=0.5, label='C6 met')
    ax.scatter(q[bad], dev[bad], s=64, color=RED, edgecolor='k', lw=0.5, label='C6 violated')
    ax.axhline(0.5, color=RED, ls='--', lw=2, label='limit $0.5^\\circ$')
    ax.set_xlabel('peak dynamic pressure (kPa)')
    ax.set_ylabel('thrust-misalignment deviation (deg)')
    ax.set_yscale('log')
    ax.legend(frameon=False, loc='upper right')
    ax.set_title('(a) Authority-limited mechanism')

    ax = axes[1]
    mach = np.array([r['mach'] for r in judged])
    sm = np.array([r['smPct'] for r in judged])
    bad4 = np.array([r['g']['C4'] > 0 for r in judged])
    ax.scatter(mach[~bad4], sm[~bad4], s=64, color=BLUE, edgecolor='k', lw=0.5, label='C4 met')
    ax.scatter(mach[bad4], sm[bad4], s=64, color=RED, edgecolor='k', lw=0.5, label='C4 violated')
    ax.axhspan(3.0, 8.0, color=GREEN, alpha=0.12, label='requirement 3–8 %')
    ax.set_xlabel('launch Mach number')
    ax.set_ylabel('static margin (% $L_{ref}$)')
    ax.legend(frameon=False, loc='upper left')
    ax.set_title('(b) Stability-limited mechanism')

    ax = axes[2]
    sat = np.array([100 * r['saturation'] for r in judged])
    nz = np.array([r['maxNz'] for r in judged])
    sc = ax.scatter(q, nz, s=70, c=sat, cmap='viridis', edgecolor='k', lw=0.5)
    cb = fig.colorbar(sc, ax=ax, pad=0.02)
    cb.set_label('fin saturation (% of burn)')
    ax.set_xlabel('peak dynamic pressure (kPa)')
    ax.set_ylabel('peak lateral load factor (g)')
    ax.set_yscale('log')
    ax.set_title('(c) Drive-limited excursions')
    ax.annotate('climb group', xy=(346, 59), xytext=(360, 20), fontsize=12,
                arrowprops=dict(arrowstyle='->', lw=1.2, color='k'))

    fig.suptitle('The three failure mechanisms are separable in the recorded quantities', y=1.02)
    fig.tight_layout()
    save(fig, 'fig16_mechanisms.png')


# ----------------------------------------------------------------------
# Fig. 16  OpenMDAO optimisation history
# ----------------------------------------------------------------------
def fig_optimize():
    d = load('e2_optimize.json')
    hist = [h for h in d['history'] if 'f' in h]
    steps = [h['step'] for h in hist]
    f = [h['f'] for h in hist]
    gmax = [max(h['g']) for h in hist]
    cep = [h['cep'] for h in hist]
    miss = [h['miss'] for h in hist]
    keys = ['ln', 'D', 'Sf', 'xf', 'lg', 'dt', 'wc', 'kg']
    lo = {'ln': 0.40, 'D': 0.185, 'Sf': 0.240, 'xf': 3.10, 'lg': 1.62, 'dt': 0.068, 'wc': 12.0, 'kg': 3.0}
    hi = {'ln': 0.62, 'D': 0.220, 'Sf': 0.400, 'xf': 3.44, 'lg': 2.08, 'dt': 0.082, 'wc': 24.0, 'kg': 5.5}

    fig, axes = plt.subplots(1, 3, figsize=(17, 5.0))

    ax = axes[0]
    ax.plot(steps, f, 'o-', color=BLUE, lw=2.2, ms=6, label='propellant mass')
    ax.set_xlabel('outer SQP step')
    ax.set_ylabel('propellant mass (kg)', color=BLUE)
    ax.tick_params(axis='y', labelcolor=BLUE)
    ax2 = ax.twinx()
    ax2.plot(steps, gmax, 's--', color=ORANGE, lw=2.0, ms=5, label='max $g_k$')
    ax2.axhline(0, color=RED, ls=':', lw=1.8)
    ax2.set_ylabel('worst constraint, $\\max_k g_k$', color=ORANGE)
    ax2.tick_params(axis='y', labelcolor=ORANGE)
    ax.set_title('(a) Objective and feasibility')
    ax.grid(alpha=0.3)

    ax = axes[1]
    for k, c in zip(keys, [BLUE, ORANGE, GREEN, RED, PURPLE, GREY, '#00838f', '#8d6e63']):
        series = [(h['x'][k] - lo[k]) / (hi[k] - lo[k]) for h in hist]
        ax.plot(steps, series, lw=1.9, label=k)
    ax.set_xlabel('outer SQP step')
    ax.set_ylabel('design variable (normalised box)')
    ax.set_ylim(-0.03, 1.03)
    ax.legend(ncol=2, frameon=False, fontsize=12, loc='center right')
    ax.set_title('(b) Eight design variables')
    ax.grid(alpha=0.3)

    ax = axes[2]
    ax.plot(steps, cep, 'o-', color=GREEN, lw=2.2, ms=6, label='CEP (m), spec 3.0 m')
    ax.plot(steps, miss, 's--', color=PURPLE, lw=2.0, ms=5, label='miss distance (m)')
    ax.set_xlabel('outer SQP step')
    ax.set_ylabel('metres')
    ax.legend(frameon=False)
    ax.set_title('(c) Accuracy indices')
    ax.grid(alpha=0.3)

    fig.suptitle('Guidance-accuracy optimisation with the stage-9 plugin: 199 chain evaluations, 22 OpenMDAO calls', y=1.02)
    fig.tight_layout()
    save(fig, 'fig17_optimize.png')


# ----------------------------------------------------------------------
# Fig. 17  equal-budget comparison, quality against cost
# ----------------------------------------------------------------------
def _mean_curve(runs, field, bins=40):
    budget_max = min(max(t['budget'] for t in r['trajectory']) for r in runs)
    grid = np.linspace(0, budget_max, bins)
    curves = []
    for r in runs:
        b = np.array([t['budget'] for t in r['trajectory']])
        y = np.array([t[field] for t in r['trajectory']])
        curves.append(np.interp(grid, -b, y) if False else np.interp(grid, np.cumsum(np.ones_like(b)), y))
    return grid, np.mean(curves, axis=0)


def fig_quality_cost():
    d = load('e3_arms.json')
    res = d['results']
    agg = d['aggregate']
    order = ['A', 'B', 'C', 'D', 'E', 'F']
    colours = {'A': GREY, 'B': '#4a7ab5', 'C': BLUE, 'D': ORANGE, 'E': GREEN, 'F': RED}
    names = {'A': 'A fixed workflow', 'B': 'B static fidelity', 'C': 'C dual-state controller',
             'D': 'D scalar indicator', 'E': 'E rule engine', 'F': 'F regeneration'}

    fig = plt.figure(figsize=(15.5, 10.6))
    gs = fig.add_gridspec(2, 2, hspace=0.36, wspace=0.24)

    ax = fig.add_subplot(gs[0, 0])
    for arm in order:
        runs = res[arm]
        maxlen = min(len(r['trajectory']) for r in runs)
        b = np.mean([[t['budget'] for t in r['trajectory'][:maxlen]] for r in runs], axis=0)
        j = np.mean([[t['J'] for t in r['trajectory'][:maxlen]] for r in runs], axis=0)
        ax.plot(b, j, lw=2.2, color=colours[arm], label=names[arm])
    ax.set_xlabel('budget consumed (L1-equivalents)')
    ax.set_ylabel('propellant mass at the incumbent (kg)')
    ax.legend(frameon=False, fontsize=11)
    ax.grid(alpha=0.3)
    ax.set_title('(a) Objective against budget')

    ax = fig.add_subplot(gs[0, 1])
    x = np.arange(len(order))
    w = 0.38
    promo = [agg[a]['l2Promotions'] for a in order]
    patches = [agg[a]['reconfigurations'] for a in order]
    ax.bar(x - w / 2, promo, w, color=BLUE, edgecolor='k', lw=0.7, label='solver-backed promotions')
    ax.bar(x + w / 2, patches, w, color=ORANGE, edgecolor='k', lw=0.7, label='reconfigurations')
    for i, (p, q) in enumerate(zip(promo, patches)):
        ax.text(i - w / 2, p + 0.2, f'{p:.1f}', ha='center', fontsize=12)
        ax.text(i + w / 2, q + 0.2, f'{q:.1f}', ha='center', fontsize=12)
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_xlabel('orchestration arm')
    ax.set_ylabel('count per campaign (mean of ten seeds)')
    ax.legend(frameon=False)
    ax.set_title('(b) Allocation of the budget')

    ax = fig.add_subplot(gs[1, 0])
    own = [100 * agg[a]['passRate'] for a in order]
    ref = [100 * agg[a]['refPassRate'] for a in order]
    ax.bar(x - 0.2, own, 0.4, color=BLUE, edgecolor='k', lw=0.7, label="at the arm's own model")
    ax.bar(x + 0.2, ref, 0.4, color=ORANGE, edgecolor='k', lw=0.7, label='at the common reference fidelity')
    ax.axhline(59.2, color=RED, ls=':', lw=1.8, label='baseline design, 59.2 %')
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_ylim(0, 100)
    ax.set_ylabel('pass rate (%)')
    ax.legend(frameon=False, fontsize=11, loc='lower right')
    ax.set_title('(c) Design quality')

    ax = fig.add_subplot(gs[1, 1])
    nb = [agg[a].get('unflaggedBreaches', 0.0) for a in order]
    out = [agg[a].get('outsideAtOwnLevel', 0.0) for a in order]
    ax.bar(x - 0.2, nb, 0.4, color=RED, edgecolor='k', lw=0.7, label='breaches recorded in the audit')
    ax.bar(x + 0.2, out, 0.4, color=GREY, edgecolor='k', lw=0.7, label='conditions out of band at the end')
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_ylabel('count of the 49 judged conditions')
    ax.legend(frameon=False, fontsize=11)
    ax.set_title('(d) Validity of the evaluation')

    fig.suptitle('Six orchestration policies at equal budget: 12 000 L1-equivalents, ten seeds per arm', y=0.98)
    save(fig, 'fig18_arms.png')



# ----------------------------------------------------------------------
# Fig. 18  arm metrics
# ----------------------------------------------------------------------
def fig_arms():
    d = load('e3_arms.json')
    agg = d['aggregate']
    order = ['A', 'B', 'C', 'D', 'E', 'F']
    fig, axes = plt.subplots(1, 3, figsize=(16.5, 5.0))
    x = np.arange(len(order))

    ax = axes[0]
    own = [100 * agg[a]['passRate'] for a in order]
    ref = [100 * agg[a]['refPassRate'] for a in order]
    ax.bar(x - 0.2, own, 0.4, color=BLUE, edgecolor='k', lw=0.7, label='at the arm\'s own model')
    ax.bar(x + 0.2, ref, 0.4, color=ORANGE, edgecolor='k', lw=0.7, label='at the common reference fidelity')
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_ylim(0, 100)
    ax.set_ylabel('pass rate (%)')
    ax.legend(frameon=False, fontsize=12, loc='lower right')
    ax.set_title('(a) Design quality')

    ax = axes[1]
    nb = [agg[a].get('unflaggedBreaches', 0.0) for a in order]
    out = [agg[a].get('outsideAtOwnLevel', 0.0) for a in order]
    ax.bar(x - 0.2, nb, 0.4, color=RED, edgecolor='k', lw=0.7, label='breaches in the record')
    ax.bar(x + 0.2, out, 0.4, color=GREY, edgecolor='k', lw=0.7, label='conditions out of band at the end')
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_ylabel('count')
    ax.legend(frameon=False, fontsize=12)
    ax.set_title('(b) Validity of the evaluation')

    ax = axes[2]
    miss = [agg[a]['refMedianMiss'] for a in order]
    p90 = [agg[a]['p90Miss'] for a in order]
    ax.bar(x - 0.2, miss, 0.4, color=GREEN, edgecolor='k', lw=0.7, label='median miss')
    ax.bar(x + 0.2, p90, 0.4, color=PURPLE, edgecolor='k', lw=0.7, label='90th percentile')
    ax.set_xticks(x)
    ax.set_xticklabels(order)
    ax.set_ylabel('miss distance (m)')
    ax.legend(frameon=False, fontsize=12)
    ax.set_title('(c) Dispersion at the reference fidelity')

    fig.suptitle('Arm-level metrics, ten seeds per arm', y=1.02)
    fig.tight_layout()
    save(fig, 'fig18_arms.png')


# ----------------------------------------------------------------------
# Fig. 19  threshold plane
# ----------------------------------------------------------------------
def fig_threshold():
    d = load('e5_sweep.json')
    grid = d['grid']
    te = sorted({g['thetaE'] for g in grid})
    tp = sorted({g['thetaP'] for g in grid})
    P = np.array([[[g['passRate'] for g in grid if g['thetaE'] == a and g['thetaP'] == b][0] * 100
                   for b in tp] for a in te])
    R = np.array([[[g['reconfigurations'] for g in grid if g['thetaE'] == a and g['thetaP'] == b][0]
                   for b in tp] for a in te])

    e3 = load('e3_arms.json')
    traj = max(e3['results']['C'], key=lambda r: len(r['trajectory']))['trajectory']
    marked = False
    budget = [t['budget'] for t in traj]
    pd = [t['pd'] for t in traj]
    pz = [t['pz'] for t in traj]

    maps = load('e7_maps.json')['maps']
    ids = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']

    fig, axes = plt.subplots(1, 3, figsize=(17.5, 5.4))

    ax = axes[0]
    ax.plot(budget, pd, lw=2.3, color=BLUE, label=r'design pressure $p_d$')
    ax.plot(budget, pz, lw=2.3, color=ORANGE, label=r'process pressure $p_z$')
    ax.axhline(0.60, color=RED, ls=':', lw=2, label=r'$\theta_e = 0.60$')
    ax.axhline(0.45, color=GREEN, ls='--', lw=2, label=r'$\theta_p = 0.45$')
    for t in traj:
        if t['action'] in ('patch', 'escalate') and t['budget'] > 0:
            if not marked:
                ax.axvline(t['budget'], color=RED, lw=2.2)
                ax.annotate('the one repair executed', xy=(t['budget'], 0.80),
                            xytext=(t['budget'] + 1500, 0.80), fontsize=13, color=RED,
                            arrowprops=dict(arrowstyle='->', lw=1.4, color=RED))
                marked = True
    ax.set_xlabel('budget consumed (L1-equivalents)')
    ax.set_ylabel('pressure')
    ax.set_ylim(-0.03, 1.08)
    ax.grid(alpha=0.3)
    ax.legend(frameon=False, fontsize=11, loc='lower right')
    ax.set_title('(a) Decision timeline of one campaign')

    ax = axes[1]
    x = np.arange(len(ids))
    for arm, colour, off in (('A', GREY, -0.2), ('C', BLUE, 0.2)):
        row = maps[arm]['rows'][0]
        wz = [c['wz'] for c in row['constraints']]
        ax.bar(x + off, wz, 0.4, color=colour, edgecolor='k', lw=0.7, label=f'arm {arm}')
    ax.axhline(0.60, color=RED, ls=':', lw=2, label=r'$\theta_e$')
    ax.axhline(0.45, color=GREEN, ls='--', lw=2, label=r'$\theta_p$')
    ax.set_xticks(x)
    ax.set_xticklabels(ids)
    ax.set_ylabel(r'weighted process indicator $w_k\varphi_{z,k}$')
    ax.set_xlabel('constraint')
    ax.legend(frameon=False, fontsize=11, ncol=2)
    ax.set_title('(b) Process pressure at the two final designs')

    ax = axes[2]
    im = ax.imshow(P, origin='lower', aspect='auto', cmap='viridis', vmin=58, vmax=61)
    for i in range(len(te)):
        for j in range(len(tp)):
            ax.text(j, i, f'{P[i, j]:.1f}', ha='center', va='center', color='w', fontsize=13)
    ax.set_xticks(range(len(tp)))
    ax.set_xticklabels([f'{v:.2f}' for v in tp])
    ax.set_yticks(range(len(te)))
    ax.set_yticklabels([f'{v:.2f}' for v in te])
    ax.set_xlabel(r'patch threshold $\theta_p$')
    ax.set_ylabel(r'escalation threshold $\theta_e$')
    ax.set_title('(c) Pass rate over the threshold plane (%)')
    fig.colorbar(im, ax=ax, pad=0.02)

    fig.suptitle('The criterion and its sensitivity: one repair, invariant over the threshold plane', y=1.02)
    fig.tight_layout()
    save(fig, 'fig19_threshold.png')


# ----------------------------------------------------------------------
# Fig. 20  ablation
# ----------------------------------------------------------------------
def fig_ablation():
    d = load('e4_ablation.json')
    agg = d['aggregate']
    order = ['C', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5']
    labels = ['C', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5']
    fig, axes = plt.subplots(1, 3, figsize=(17, 5.2))
    x = np.arange(len(order))

    ax = axes[0]
    size = [agg[v]['meanPatchSize'] for v in order]
    ax.bar(x, size, 0.6, color=BLUE, edgecolor='k', lw=0.7)
    for i, v in enumerate(size):
        ax.text(i, v + 0.06, f'{v:.2f}', ha='center', fontsize=13)
    ax.axhline(3.0, color=RED, ls='--', lw=1.8, label='minimality bound $|V_\\pi|\\leq 3$')
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=11)
    ax.set_ylabel('mean patch size $|V_\\pi|$')
    ax.legend(frameon=False)
    ax.set_title('(a) Size of a repair')

    ax = axes[1]
    out = [agg[v]['outsideAtOwnLevel'] for v in order]
    flag = [agg[v]['auditFlagged'] for v in order]
    ax.bar(x - 0.2, out, 0.4, color=RED, edgecolor='k', lw=0.7, label='conditions out of band')
    ax.bar(x + 0.2, flag, 0.4, color=GREY, edgecolor='k', lw=0.7, label='findings in the record')
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=11)
    ax.set_ylabel('count')
    ax.legend(frameon=False, fontsize=12)
    ax.set_title('(b) Invalid evaluations')

    ax = axes[2]
    bpr = [agg[v]['budgetPerReconfiguration'] for v in order]
    ax.bar(x, bpr, 0.6, color=ORANGE, edgecolor='k', lw=0.7)
    for i, v in enumerate(bpr):
        ax.text(i, v + max(bpr) * 0.02, f'{v:.0f}', ha='center', fontsize=12)
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=11)
    ax.set_ylabel('budget per reconfiguration (L1-eq)')
    ax.set_title('(c) Cost of a repair')

    fig.suptitle('Ablation: removing one mechanism from the proposed arm', y=1.02)
    fig.tight_layout()
    save(fig, 'fig20_ablation.png')


# ----------------------------------------------------------------------
# Fig. 21  CRM transfer
# ----------------------------------------------------------------------
def fig_crm():
    d = load('e6_crm.json')
    res = d['results']
    fig, axes = plt.subplots(1, 2, figsize=(14.5, 5.2))

    ax = axes[0]
    for arm, colour in (('A', GREY), ('C', BLUE)):
        runs = res[arm]
        maxlen = min(len(r['trajectory']) for r in runs)
        b = np.mean([[t['budget'] for t in r['trajectory'][:maxlen]] for r in runs], axis=0)
        f = np.mean([[t['fuel'] for t in r['trajectory'][:maxlen]] for r in runs], axis=0)
        ax.plot(b, f, lw=2.4, color=colour, label=f'arm {arm}')
    ax.set_xlabel('budget consumed (L1-equivalents)')
    ax.set_ylabel('block fuel (t)')
    ax.legend(frameon=False)
    ax.grid(alpha=0.3)
    ax.set_title('(a) Block fuel against budget')

    ax = axes[1]
    reqs = [r['id'] for r in d['requirements']]
    for arm, colour, off in (('A', GREY, -0.2), ('C', BLUE, 0.2)):
        g = [np.mean([r['g'][k] for r in res[arm]]) for k in reqs]
        ax.bar(np.arange(len(reqs)) + off, g, 0.4, color=colour, edgecolor='k', lw=0.7,
               label=f'arm {arm}')
    ax.axhline(0, color='k', lw=0.9)
    ax.set_xticks(range(len(reqs)))
    ax.set_xticklabels(['W1\nf$_1$', 'W2\nfree play', 'W3\ntrim', 'W4\nSM', 'W5\n$\\omega_r/\\omega_p$', 'W6\ngust'], fontsize=12)
    ax.set_ylabel('constraint value $g_k$ at the final design')
    ax.legend(frameon=False)
    ax.set_title('(b) Binding constraint set')

    fig.suptitle('Transfer of the controller to the NASA CRM wing–body', y=1.02)
    fig.tight_layout()
    save(fig, 'fig21_crm.png')


if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'all'
    jobs = {
        'conditions': fig_conditions,
        'mechanisms': fig_mechanisms,
        'optimize': fig_optimize,
        'quality_cost': fig_quality_cost,
        'threshold': fig_threshold,
        'ablation': fig_ablation,
        'crm': fig_crm,
    }
    for name, fn in jobs.items():
        if which not in ('all', name):
            continue
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            print(f'FAILED {name}: {exc}')
