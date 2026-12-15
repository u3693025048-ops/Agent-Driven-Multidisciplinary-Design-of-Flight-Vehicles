"""Create one isolated group workspace with a seeded fault.

    python code/groups/setup.py --group agent-F1 --scenario F1
    python code/groups/setup.py --group dyn-F1 --scenario F1

Every group gets its own copy of the model under code/groups/<group>/AIM7, its own build directory and
its own state file. The same scenario always seeds the same bytes, and the manifest records the hash so a
run can be shown to have started from the declared state.

Scenarios:
    F0  clean
    F1  aero table biased: the pitching-moment calibration is off by a factor
    F2  servo lag out of spec: torque time constant tripled
    F3  thrust misalignment: lateral thrust offset introduced
    F4  structural frequency low: the rate-loop gain the margin was sized for no longer holds
    F5  channel map crossed: the acceleration channels are swapped
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'code', 'om', 'AIM7')


def read(p):
    return open(p, encoding='utf-8').read()


def write(p, s):
    open(p, 'w', encoding='utf-8').write(s)


def seed(group_dir, scenario):
    pkg = os.path.join(group_dir, 'AIM7')
    if os.path.isdir(pkg):
        shutil.rmtree(pkg)
    shutil.copytree(SRC, pkg)

    aero = os.path.join(pkg, 'Aerodynamics.mo')
    autopilot = os.path.join(pkg, 'Autopilot.mo')
    mission = os.path.join(pkg, 'Mission.mo')
    prop = os.path.join(pkg, 'Propulsion.mo')

    notes = []
    if scenario == 'F1':
        s = read(aero)
        s = re.sub(r'parameter Real kCM = -?[0-9.]+', 'parameter Real kCM = -1.8', s, count=1)
        write(aero, s)
        notes.append('kCM forced to -1.8: the moment table is over-calibrated by 80 per cent')
    elif scenario == 'F2':
        s = read(mission)
        s = re.sub(r'parameter Real tauServo = -?[0-9.]+', 'parameter Real tauServo = 0.165', s, count=1)
        write(mission, s)
        notes.append('tauServo tripled to 0.165 s: the rate loop is no longer a third below the servo')
    elif scenario == 'F3':
        s = read(prop)
        s = re.sub(r'parameter Real eps_z = -?[0-9.]+', 'parameter Real eps_z = 0.010', s, count=1)
        write(prop, s)
        notes.append('thrust misalignment 10 mrad: a side force and a pitching moment appear')
    elif scenario == 'F4':
        s = read(autopilot)
        s = re.sub(r'parameter Real Kq = -?[0-9.]+', 'parameter Real Kq = 6.0', s, count=1)
        write(mission, s)
        notes.append('rate gain doubled: the margin sized against 1.98 Hz of first bending no longer holds')
    elif scenario == 'F5':
        s = read(mission)
        s = s.replace('  autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
                      '  autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};', 1)
        s = s.replace('  autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};',
                      '  autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};', 1)
        write(mission, s)
        notes.append('acceleration channels crossed')
    elif scenario == 'M1':
        # crossed channels + servo lag tripled + thrust misalignment
        s = read(mission)
        s = s.replace('  autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
                      '  autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};', 1)
        s = s.replace('  autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};',
                      '  autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};', 1)
        s = re.sub(r'parameter Real tauServo = -?[0-9.]+', 'parameter Real tauServo = 0.165', s, count=1)
        write(mission, s)
        p2 = read(prop)
        p2 = re.sub(r'parameter Real eps_z = -?[0-9.]+', 'parameter Real eps_z = 0.010', p2, count=1)
        write(prop, p2)
        notes.append('M1: channels crossed, servo lag tripled, thrust misaligned 10 mrad')
    elif scenario == 'M2':
        # rate gain doubled + nearly neutral airframe + thrust misalignment
        s = read(autopilot)
        s = re.sub(r'parameter Real Kq = -?[0-9.]+', 'parameter Real Kq = 6.0', s, count=1)
        write(autopilot, s)
        a2 = read(aero)
        a2 = re.sub(r'parameter Real kCM = -?[0-9.]+', 'parameter Real kCM = -0.3', a2, count=1)
        write(aero, a2)
        p2 = read(prop)
        p2 = re.sub(r'parameter Real eps_z = -?[0-9.]+', 'parameter Real eps_z = 0.010', p2, count=1)
        write(prop, p2)
        notes.append('M2: rate gain doubled, static margin cut to 0.3, thrust misaligned')
    elif scenario == 'S3':
        # rate gain doubled + thrust misaligned: two units, one of them only visible through the process state
        s = read(autopilot)
        s = re.sub(r'parameter Real Kq = -?[0-9.]+', 'parameter Real Kq = 6.0', s, count=1)
        write(autopilot, s)
        p2 = read(prop)
        p2 = re.sub(r'parameter Real eps_z = -?[0-9.]+', 'parameter Real eps_z = 0.010', p2, count=1)
        write(prop, p2)
        notes.append('S3: rate gain doubled, thrust misaligned 10 mrad')
    elif scenario == 'S4':
        # four faults over two units, and one unit carries two of them
        s = read(mission)
        s = s.replace('  autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
                      '  autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};', 1)
        s = s.replace('  autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};',
                      '  autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};', 1)
        s = re.sub(r'parameter Real tauServo = -?[0-9.]+', 'parameter Real tauServo = 0.165', s, count=1)
        write(mission, s)
        a2 = read(autopilot)
        a2 = re.sub(r'parameter Real Kq = -?[0-9.]+', 'parameter Real Kq = 6.0', a2, count=1)
        write(autopilot, a2)
        p2 = read(prop)
        p2 = re.sub(r'parameter Real eps_z = -?[0-9.]+', 'parameter Real eps_z = 0.010', p2, count=1)
        write(prop, p2)
        notes.append('S4: channels crossed, servo lag tripled, rate gain doubled, thrust misaligned')
    elif scenario == 'S1':
        # the single-defect case: the acceleration channels are crossed
        s = read(mission)
        s = s.replace('  autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
                      '  autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};', 1)
        s = s.replace('  autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};',
                      '  autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};', 1)
        write(mission, s)
        notes.append('S1: acceleration channels crossed')
    elif scenario == 'F0':
        notes.append('clean model')
    else:
        raise SystemExit('unknown scenario ' + scenario)

    digest = hashlib.sha256()
    for name in sorted(os.listdir(pkg)):
        if name.endswith('.mo'):
            digest.update(read(os.path.join(pkg, name)).encode('utf-8'))
    manifest = {
        'group': os.path.basename(group_dir),
        'scenario': scenario,
        'seededHash': digest.hexdigest()[:16],
        'notes': notes,
    }
    write(os.path.join(group_dir, 'manifest.json'), json.dumps(manifest, indent=1))
    return manifest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--group', required=True)
    ap.add_argument('--scenario', required=True)
    a = ap.parse_args()
    gdir = os.path.join(HERE, a.group)
    os.makedirs(gdir, exist_ok=True)
    m = seed(gdir, a.scenario)
    print('group %-16s scenario %-3s hash %s' % (m['group'], m['scenario'], m['seededHash']))
    for n in m['notes']:
        print('  ', n)


main()
