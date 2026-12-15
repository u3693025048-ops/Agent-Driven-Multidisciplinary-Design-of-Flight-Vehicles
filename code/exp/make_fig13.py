"""The thrust-control and flight figure, re-plotted in the paper's own style.

The previous version stacked two exported pictures, so it carried two levels of lettering
— an outer (a)/(b) and the inner (a)-(d)/(a)-(c) of the original plots — and the two
levels used different type sizes. This plots the six panels from the model instead:
thrust, misalignment side force and disturbance moment from the flight log and the
lateral offset constants, and the three flight panels from the same log.
"""
import json

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.ticker import MaxNLocator  # noqa: E402

LABEL_PX = 15


def load():
    with open('code/exp/out/fig13_data.json', encoding='utf-8') as f:
        return json.load(f)


def style(ax, title):
    ax.set_title(title, fontsize=LABEL_PX, loc='left', fontweight='bold', pad=8)
    ax.grid(alpha=0.3)
    ax.tick_params(labelsize=13)


def main():
    d = load()
    thrust = np.array(d['thrust'], dtype=float)
    t, T = thrust[:, 0], thrust[:, 1] / 1000.0
    flight = d['flight']
    ft = np.array([r['t'] for r in flight])
    fh = np.array([r['h'] for r in flight]) / 1000.0
    fr = np.array([r['range'] for r in flight]) / 1000.0
    fm = np.array([r['mach'] for r in flight])
    fq = np.array([r['q'] for r in flight]) / 1000.0
    fa = np.array([r['alpha'] for r in flight])
    fg = np.array([r['gamma'] for r in flight])

    eps, eT = d['epsT'], d['eT']
    force = T * 1000.0 * np.sin(eps)

    fig, axes = plt.subplots(2, 3, figsize=(17.5, 10.4))

    ax = axes[0][0]
    ax.plot(t, T, color='#1f4e9c', lw=2.4)
    ax.set_xlabel('time (s)', fontsize=14)
    ax.set_ylabel('thrust (kN)', fontsize=14)
    ax.set_xlim(0, 60)
    style(ax, '(a) Thrust: boost and sustain')

    ax = axes[0][1]
    ax.plot(t, force * np.cos(np.radians(30)), color='#1f4e9c', lw=2.2, label=r'$T_y$')
    ax.plot(t, force * np.sin(np.radians(30)), color='#c1440e', lw=2.2, label=r'$T_z$')
    ax.set_xlabel('time (s)', fontsize=14)
    ax.set_ylabel('side force (N)', fontsize=14)
    ax.set_xlim(0, 60)
    ax.legend(fontsize=13, frameon=False)
    style(ax, '(b) Misalignment side forces')

    ax = axes[0][2]
    ax.plot(t, T * 1000.0 * eT, color='#444444', lw=2.2)
    ax.set_xlabel('time (s)', fontsize=14)
    ax.set_ylabel(r'$|M|$ (N·m)', fontsize=14)
    ax.set_xlim(0, 60)
    style(ax, '(c) Disturbance moment from the thrust offset')

    ax = axes[1][0]
    sc = ax.scatter(fr, fh, c=fm, s=8, cmap='viridis')
    cb = fig.colorbar(sc, ax=ax, pad=0.02)
    cb.set_label('Mach', fontsize=13)
    cb.ax.tick_params(labelsize=12)
    ax.set_xlabel('downrange (km)', fontsize=14)
    ax.set_ylabel('altitude (km)', fontsize=14)
    style(ax, '(d) Flight profile')

    ax = axes[1][1]
    ax.plot(ft, fm, color='#1f4e9c', lw=2.2)
    ax.set_xlabel('time (s)', fontsize=14)
    ax.set_ylabel('Mach', fontsize=14, color='#1f4e9c')
    ax.tick_params(axis='y', labelcolor='#1f4e9c')
    twin = ax.twinx()
    twin.plot(ft, fq, color='#c1440e', lw=2.2, ls='--')
    twin.set_ylabel(r'$\bar{q}$ (kPa)', fontsize=14, color='#c1440e')
    twin.tick_params(axis='y', labelcolor='#c1440e', labelsize=13)
    style(ax, '(e) Mach number and dynamic pressure')

    ax = axes[1][2]
    ax.plot(ft, fa, color='#2e7d32', lw=2.2, label=r'$\alpha$')
    ax.plot(ft, fg, color='#444444', lw=2.2, label=r'$\gamma$')
    ax.set_xlabel('time (s)', fontsize=14)
    ax.set_ylabel('angle (deg)', fontsize=14)
    ax.legend(fontsize=13, frameon=False)
    style(ax, '(f) Incidence and flight-path angle')

    fig.tight_layout()
    out = 'paper/figures_v9/fig13_thrust_flight.png'
    fig.savefig(out, dpi=300, bbox_inches='tight')
    print('wrote', out)


main()
