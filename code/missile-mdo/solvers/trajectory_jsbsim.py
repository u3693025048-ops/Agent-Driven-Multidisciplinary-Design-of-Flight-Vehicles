"""Trajectory unit engine: JSBSim flight of the AIM-7 FDM against a target.

argv[1] = work directory. The job names the aircraft directory, the initial
condition and the engagement geometry; the script flies the FDM and reports the
closest approach, which is the miss distance the chain consumes.
"""
import json
import math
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


def main():
    import jsbsim

    job = load()
    data_dir = job['dataDir']
    aircraft = job.get('aircraft', 'aim7')
    condition = job['condition']
    design = job['design']

    altitude_ft = float(condition['altitudeKm']) * 3280.8399
    mach = float(condition['mach'])
    # speed of sound at the launch altitude, then true airspeed in ft/s
    temperature = 288.15 - 0.0065 * float(condition['altitudeKm']) * 1000.0
    sound = math.sqrt(1.4 * 287.05 * temperature)
    vtrue_fps = mach * sound * 3.2808399
    range_m = float(condition['rangeKm']) * 1000.0
    target_speed = float(condition.get('targetSpeed', 300.0))
    target_g = float(condition.get('targetG', 0.0))
    aspect = condition.get('aspect', 'head-on')
    head_on = aspect != 'tail-chase'

    fdm = jsbsim.FGFDMExec(None)
    fdm.set_debug_level(0)
    fdm.set_aircraft_path(os.path.join(data_dir, 'aircraft'))
    fdm.set_engine_path(os.path.join(data_dir, 'engine'))
    fdm.set_systems_path(os.path.join(data_dir, 'systems'))
    if not fdm.load_model(aircraft):
        raise RuntimeError('JSBSim could not load aircraft "%s" from %s' % (aircraft, data_dir))

    setp = getattr(fdm, 'set_property_value', None) or getattr(fdm, 'set_property')
    getp = getattr(fdm, 'get_property_value', None) or getattr(fdm, 'get_property')

    setp('ic/h-sl-ft', altitude_ft)
    setp('ic/vt-fps', vtrue_fps)
    setp('ic/gamma-deg', 0.0)
    setp('ic/phi-deg', 0.0)
    setp('ic/theta-deg', 0.0)
    setp('ic/psi-true-deg', 0.0)
    setp('propulsion/starter_cmd', 1.0)
    setp('propulsion/cutoff_cmd', 0.0)
    if hasattr(fdm, 'run_ic'):
        fdm.run_ic()
    else:
        fdm.reset_to_initial_conditions()

    dt = 0.01
    fdm.set_dt(dt)
    steps = int(job.get('steps', 2000))

    # target state: starts down-range and flies toward (or away from) the missile
    tx = range_m
    ty = 0.0
    tvy = 0.0
    tsign = -1.0 if head_on else 1.0

    min_range = float('inf')
    min_range_at = 0.0
    max_mach = 0.0
    max_g = 0.0
    samples = []
    t = 0.0
    intercepted = False

    for step in range(steps):
        fdm.run()
        t += dt
        x = getp('position/h-sl-ft')  # altitude, ft
        # horizontal displacement is accumulated from the horizontal velocity
        v_north = getp('velocities/v-north-fps')
        v_east = getp('velocities/v-east-fps')
        v_down = getp('velocities/v-down-fps')
        mach_now = getp('velocities/mach')
        nz = getp('accelerations/nz')
        max_mach = max(max_mach, mach_now or 0.0)
        max_g = max(max_g, abs(nz or 0.0))

        mx = step * (v_north or 0.0) * dt * 0.3048
        my = step * (v_east or 0.0) * dt * 0.3048

        tx += tsign * target_speed * dt
        tvy += -target_g * 9.80665 * dt
        ty += tvy * dt

        dx = tx - mx
        dy = ty - my
        distance = math.hypot(dx, dy)
        if distance < min_range:
            min_range = distance
            min_range_at = t
        if step % 25 == 0 and len(samples) < 240:
            samples.append({
                't': round(t, 3),
                'altM': round((x or 0.0) * 0.3048, 1),
                'mach': round(mach_now or 0.0, 3),
                'vNorth': round(v_north or 0.0, 1),
                'range': round(distance, 1),
            })
        if distance < 1.5 and t > 1.0:
            intercepted = True
            break
        if (x or 0.0) <= 0.0:
            break

    save({
        'tool': 'JSBSim',
        'jsbsimVersion': getattr(jsbsim, '__version__', ''),
        'miss': max(0.05, min_range if math.isfinite(min_range) else range_m),
        'missAt': min_range_at,
        'flightTime': t,
        'intercepted': intercepted,
        'maxMach': max_mach,
        'maxNz': max_g,
        'samples': samples,
        'aircraft': aircraft,
        'targetSpeed': target_speed,
        'aspect': aspect,
    })


try:
    main()
except Exception:  # noqa: BLE001
    save({'error': traceback.format_exc()[-1800:]})
    sys.exit(1)
