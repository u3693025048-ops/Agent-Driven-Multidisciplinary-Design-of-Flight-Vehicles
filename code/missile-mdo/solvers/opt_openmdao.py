"""Optimisation unit engine: one SLSQP step through OpenMDAO.

argv[1] = work directory. The job carries the objective and constraint values at
the incumbent together with their gradients (the finite differences the chain
already assembled). The step solves the sequential quadratic subproblem

    minimise   f0 + df . d
    subject to g0 + dg . d <= 0,   xl <= x0 + d <= xu

with OpenMDAO's ScipyOptimizeDriver, which is the system-level search of the
reference implementation; the fallback runs the same problem through
scipy.optimize directly and says so in the result.
"""
import json
import os
import sys
import traceback

WORK = sys.argv[1]


def load():
    with open(os.path.join(WORK, 'job.json'), 'r', encoding='utf-8') as handle:
        return json.load(handle)


def save(payload):
    with open(os.path.join(WORK, 'result.json'), 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)


def solve_openmdao(x0, xl, xu, f0, df, g0, dg):
    import numpy as np
    import openmdao.api as om

    n = len(x0)
    m = len(g0)
    # ExecComp is an explicit component: every output must be assigned once, in a
    # single expression, without reading itself first.
    exprs = ['obj = f0' + ''.join(' + df_%d * x_%d' % (i, i) for i in range(n))]
    for j in range(m):
        exprs.append('g_%d = c0_%d%s' % (j, j, ''.join(' + dg_%d_%d * x_%d' % (j, i, i) for i in range(n))))

    declared = {'f0': f0,
                **{('df_%d' % i): float(df[i]) for i in range(n)},
                **{('x_%d' % i): 0.0 for i in range(n)},
                'obj': 0.0}
    for j in range(m):
        declared['c0_%d' % j] = float(g0[j])
        declared['g_%d' % j] = 0.0
        for i in range(n):
            declared['dg_%d_%d' % (j, i)] = float(dg[j][i])

    # One component: every promoted name is declared exactly once, which is the
    # condition OpenMDAO requires for promotes=['*'].
    problem = om.Problem()
    problem.model.add_subsystem('lin', om.ExecComp('; '.join(exprs), **declared), promotes=['*'])
    for i in range(n):
        problem.model.add_design_var('x_%d' % i, lower=xl[i] - x0[i], upper=xu[i] - x0[i])
    problem.model.add_objective('obj')
    for j in range(m):
        problem.model.add_constraint('g_%d' % j, upper=0.0)
    problem.driver = om.ScipyOptimizeDriver(optimizer='SLSQP', disp=False, maxiter=60)
    problem.setup()
    problem.set_solver_print(level=0)
    problem.run_driver()
    step = np.array([problem.get_val('x_%d' % i)[0] for i in range(n)])
    return step, 'openmdao'


def solve_scipy(x0, xl, xu, f0, df, g0, dg):
    import numpy as np
    from scipy.optimize import minimize

    f = lambda d: f0 + float(np.dot(df, d))
    cons = []
    if len(g0) > 0:
        cons.append({
            'type': 'ineq',
            'fun': lambda d: -(g0 + np.dot(np.asarray(dg), d)),
            'jac': lambda d: -np.asarray(dg),
        })
    bounds = [(xl[i] - x0[i], xu[i] - x0[i]) for i in range(len(x0))]
    result = minimize(f, np.zeros(len(x0)), jac=lambda d: np.asarray(df),
                      bounds=bounds, constraints=cons, method='SLSQP',
                      options={'maxiter': 60, 'ftol': 1e-10})
    return np.asarray(result.x), 'scipy-slsqp'


def main():
    import numpy as np

    job = load()
    x0 = np.asarray(job['x0'], dtype=float)
    xl = np.asarray(job['xl'], dtype=float)
    xu = np.asarray(job['xu'], dtype=float)
    f0 = float(job['f0'])
    df = np.asarray(job['df'], dtype=float)
    g0 = np.asarray(job.get('g0', []), dtype=float)
    dg = np.asarray(job.get('dg', []), dtype=float)

    try:
        step, solver = solve_openmdao(x0, xl, xu, f0, df, g0, dg)
    except Exception as exc:  # noqa: BLE001 - the fallback is part of the contract
        step, solver = solve_scipy(x0, xl, xu, f0, df, g0, dg)
        detail = str(exc).strip().splitlines()[:2]
        solver = solver + ' (openmdao failed: %s)' % (' / '.join(detail) or type(exc).__name__)

    x_new = x0 + step
    save({
        'tool': 'OpenMDAO' if solver.startswith('openmdao') else 'SciPy',
        'solver': solver,
        'xNew': [float(v) for v in x_new],
        'step': [float(v) for v in step],
        'predictedObjective': float(f0 + np.dot(df, step)),
        'predictedConstraint': [float(v) for v in (g0 + np.dot(dg, step) if len(g0) else [])],
    })


try:
    main()
except Exception:  # noqa: BLE001
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
