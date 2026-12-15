"""Regenerate Figure 17 with the three panels its caption describes.

    python code/exp/fig17.py

Data: the condition-by-condition table already in the manuscript (Appendix, Table 19), parsed by
`code/exp/parse_cond_table.py` into _chk/cond_table.json. Panels:
  (a) closest approach against peak dynamic pressure, with the 5 m line;
  (b) static margin against Mach, with the design margin and the 3 % lower bound of C4;
  (c) peak lateral load factor against peak dynamic pressure, coloured by the fin-saturation fraction.
"""
import json
import os

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np

ROOT = r'C:\Users\Lenovo\Desktop\SCI2'
data = json.load(open(os.path.join(ROOT, '_chk', 'cond_table.json'), encoding='utf-8'))
rows = data['rows']

q = np.array([float(r[10]) for r in rows])
miss = np.array([float(r[7]) for r in rows])
nz = np.array([float(r[8]) for r in rows])
sat = np.array([float(r[9]) for r in rows])
mach = np.array([float(r[2]) for r in rows])
sm = np.array([float(r[12]) for r in rows])
group = np.array([r[0].split('-')[0] for r in rows])

plt.rcParams.update({'font.family': 'serif', 'font.size': 8, 'axes.linewidth': 0.6,
                     'xtick.major.width': 0.6, 'ytick.major.width': 0.6})

fig, ax = plt.subplots(1, 3, figsize=(10.4, 2.7))

# (a) the low-dynamic-pressure tail
ax[0].semilogy(q[miss > 0], miss[miss > 0], 'o', ms=3.4, color='#1f3b5c', mec='none')
ax[0].axhline(5.0, ls='--', lw=0.8, color='#a33')
ax[0].text(105, 6.2, '5 m', color='#a33', fontsize=7)
ax[0].set_xlabel('Peak dynamic pressure (kPa)')
ax[0].set_ylabel('Closest approach (m)')
ax[0].set_xlim(90, 570)
ax[0].set_title('(a) the low-dynamic-pressure tail', fontsize=8)

# (b) the static margin across Mach
order = np.argsort(mach)
ax[1].plot(mach[order], sm[order], 'o', ms=3.4, color='#1f3b5c', mec='none')
ax[1].axhline(4.41, ls='--', lw=0.8, color='#a33')
ax[1].axhline(3.0, ls=':', lw=0.8, color='0.35')
ax[1].text(0.72, 4.55, 'design margin 4.41 %', color='#a33', fontsize=7)
ax[1].text(0.72, 3.08, 'C4 lower bound 3 %', color='0.35', fontsize=7)
ax[1].set_xlabel('Mach number')
ax[1].set_ylabel(r'Static margin (% of $L_{ref}$)')
ax[1].set_ylim(2.2, 5.3)
ax[1].set_title('(b) the static margin across Mach', fontsize=8)

# (c) the saturation-limited climb group
sc = ax[2].scatter(q, nz, c=sat, cmap='Blues', vmin=0, vmax=max(1.0, sat.max()),
                   s=11, edgecolors='k', linewidths=0.25)
ax[2].set_xlabel('Peak dynamic pressure (kPa)')
ax[2].set_ylabel(r'Peak lateral load factor (g)')
ax[2].set_title('(c) the saturation-limited set', fontsize=8)
cb = fig.colorbar(sc, ax=ax[2], fraction=0.046, pad=0.02)
cb.set_label('fin saturation (fraction of burn)', fontsize=6.5)
cb.ax.tick_params(labelsize=6)

fig.tight_layout()
out = os.path.join(ROOT, 'paper', 'figures_v16', 'fig17_three_panel.png')
fig.savefig(out, dpi=300)
print('wrote', out, os.path.getsize(out))
print('max peak nz %.1f g at q %.0f kPa, saturation %.2f (group %s)' % (
    nz.max(), q[nz.argmax()], sat[nz.argmax()], group[nz.argmax()]))
