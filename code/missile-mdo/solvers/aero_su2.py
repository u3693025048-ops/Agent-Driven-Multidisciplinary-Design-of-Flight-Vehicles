"""Aerodynamics unit engine: SU2 Euler solution on the project mesh.

argv[1] = work directory. The job names the template case, the mesh and the
flight condition. The script writes a private config, runs SU2_CFD, and reads the
converged coefficients from the solver history, so the coefficients are the ones
the solver computed rather than a table interpolated from an earlier sweep.
"""
import csv
import json
import os
import shutil
import subprocess
import sys
import traceback

WORK = sys.argv[1]


def load():
    with open(os.path.join(WORK, 'job.json'), 'r', encoding='utf-8') as handle:
        return json.load(handle)


def save(payload):
    with open(os.path.join(WORK, 'result.json'), 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)


def rewrite_config(template, values):
    with open(template, 'r', encoding='utf-8', errors='replace') as handle:
        lines = handle.read().splitlines()
    wanted = dict(values)
    out = []
    for line in lines:
        stripped = line.strip()
        key = stripped.split('=', 1)[0].strip().upper() if '=' in stripped and not stripped.startswith('%') else None
        if key and key in wanted:
            out.append('%s= %s' % (key, wanted.pop(key)))
        else:
            out.append(line)
    for key, value in wanted.items():
        out.append('%s= %s' % (key, value))
    return '\n'.join(out) + '\n'


def last_aero_coefficients(history_path):
    with open(history_path, 'r', encoding='utf-8', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if len(rows) < 2:
        return None
    header = [cell.strip().strip('"') for cell in rows[0]]
    index = {}
    for name in ('CD', 'CL', 'CMz', 'CMx', 'CMy', 'rms[Rho]', 'Inner_Iter'):
        if name in header:
            index[name] = header.index(name)
    best = None
    for row in rows[1:]:
        if len(row) < len(header):
            continue
        try:
            record = {k: float(row[i]) for k, i in index.items()}
        except ValueError:
            continue
        best = record
    return best


def main():
    job = load()
    su2 = job['su2Exe']
    template = job['templateConfig']
    mesh = job['meshPath']
    design = job['design']
    condition = job['condition']
    iterations = int(job.get('iterations', 400))
    # A restart file written by another SU2 version or another variable set makes
    # the solver abort after writing an empty history, so it is opt-in only.
    restart = job.get('restartFile') if job.get('useRestart') is True else None
    time_step = float(job.get('timeStep', 2.0))

    area = 3.141592653589793 * (float(design['D']) ** 2) / 4.0
    # SU2's parser rejects a drive-letter path in a string value, so the mesh is
    # staged into the case directory and referenced by a bare file name.
    local_mesh = 'mesh.su2'
    try:
        shutil.copyfile(mesh, os.path.join(WORK, local_mesh))
    except Exception:  # noqa: BLE001 - fall back to the absolute path
        local_mesh = mesh.replace('\\', '/')
    config = rewrite_config(template, {
        'MACH_NUMBER': '%.4f' % float(condition['mach']),
        'AOA': '%.3f' % float(job.get('alphaDeg', 2.0)),
        'REF_AREA': '%.6f' % area,
        'REF_LENGTH': '%.4f' % float(design['D']),
        'REF_ORIGIN_MOMENT_X': '%.4f' % float(job.get('xcgM', 2.284)),
        'MESH_FILENAME': local_mesh,
        'ITER': str(iterations),
        'RESTART_SOL': 'YES' if restart and os.path.exists(restart) else 'NO',
        'OUTPUT_FILES': '( RESTART )',
        'SCREEN_WRT_FREQ_INNER': '1000',
        'HISTORY_OUTPUT': '( ITER, RMS_RES, AERO_COEFF )',
    })
    config_path = os.path.join(WORK, 'config.cfg')
    with open(config_path, 'w', encoding='utf-8') as handle:
        handle.write(config)
    if restart and os.path.exists(restart):
        shutil.copyfile(restart, os.path.join(WORK, 'restart.dat'))

    # the case directory holds config.cfg and the staged mesh
    command = [su2, 'config.cfg']
    try:
        completed = subprocess.run(command, cwd=WORK, capture_output=True, text=True,
                                   timeout=int(job.get('timeoutS', 900)))
        stdout, stderr, code = completed.stdout, completed.stderr, completed.returncode
    except subprocess.TimeoutExpired as expired:
        stdout = (expired.stdout or b'').decode('utf-8', 'replace') if isinstance(expired.stdout, bytes) else (expired.stdout or '')
        stderr = 'timeout'
        code = -9

    history = os.path.join(WORK, 'history.csv')
    if not os.path.exists(history):
        save({'error': 'SU2 produced no history.csv', 'exit': code,
              'tail': (stdout or '')[-1500:] + (stderr or '')[-800:]})
        return
    coefficients = last_aero_coefficients(history)
    if coefficients is None:
        save({'error': 'history.csv has no coefficient rows', 'exit': code})
        return

    save({
        'tool': 'SU2',
        'CL': coefficients.get('CL'),
        'CD': coefficients.get('CD'),
        'CMz': coefficients.get('CMz'),
        'iterations': int(coefficients.get('Inner_Iter', iterations)),
        'residual': coefficients.get('rms[Rho]'),
        'exit': code,
        'config': os.path.basename(config_path),
        'historyBytes': os.path.getsize(history),
        'alphaDeg': float(job.get('alphaDeg', 2.0)),
    })


try:
    main()
except Exception:  # noqa: BLE001
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
