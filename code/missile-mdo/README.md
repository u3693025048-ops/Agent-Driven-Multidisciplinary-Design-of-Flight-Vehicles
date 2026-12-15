# Missile MDO orchestration

Nine disciplinary capability plugins and one resident dynamic orchestration
controller for the multidisciplinary design of guided missiles, running inside
DeepSeek Harness.

This bundle is the executable form of the two design panels and of the
controller specified in
`Aerospace_manuscript_dual_state_orchestration_v7.docx`:

- the **nine-stage open-source toolchain** panel becomes nine registered
  capability units on a shared state bus;
- the **nine-module multidisciplinary workflow panel** becomes a Conversation
  View named *MDO orchestration*, with the module cards, the nine coupling
  relations, the two residual loops, the four controller phases and the six
  constraint rows;
- the **dynamic orchestration controller** of Section 3.3 becomes the only
  component that decides, with the dual-state coupling map, the three-way
  criterion, minimal patches, the three-level skill grammar, the audit record
  written before execution and an independent verification pass.

## Install

The bundle is a local package. Install it with Plugins → Add plugin, or from a
session with `plugin_manager`:

```
install_bundle target = <this directory>
```

The package is linked, not copied, so editing these files and toggling the bundle
reloads the Host half; a page refresh reloads the panel.

## What you get

- Twelve tools: `mdo_registry`, `mdo_evaluate`, `mdo_state`, `mdo_patch`,
  `mdo_campaign`, `mdo_campaign_online`, `mdo_engines`, `mdo_processes`,
  `mdo_optimize`, `mdo_audit`, `mdo_panel`, `mdo_grammar`.
- One Conversation View, *MDO orchestration*, in the conversation view
  navigation beside Chat, Trajectory, Gallery and Stats.
- One HTTP endpoint, `GET /api/missile-mdo/state`, which the panel polls.
- One audit log, `mdo-audit.jsonl`, written before every patch executes.
- One process policy for the engineering software: a tool is closed as soon as its
  discipline finishes, and kept warm only while a later unit of the same plan still
  needs it (see `docs/DETAIL.md`, *Tool processes*).

## Typical session

```
mdo_registry                                   # what the nine units declare
mdo_state                                      # d, z, Φ, pd/pz, the decision
mdo_campaign arm=C iterations=16               # an orchestrated campaign
mdo_campaign arm=A iterations=16               # the fixed-workflow comparator
mdo_patch apply=1                              # apply one admissible patch
mdo_audit limit=5                              # replay why the process changed
mdo_engines chain=true                         # the nine units through the real tools
mdo_processes                                  # what is open, and how much memory it holds
```

## Design notes

The full description, including the models, the calibration on the measured
artefacts of this project, the arm definitions and the limitations, is in
[`docs/DETAIL.md`](docs/DETAIL.md). The panel's data contract is in
[`PANEL_CONTRACT.md`](PANEL_CONTRACT.md).

## Limits worth stating

- The capability units evaluate low-order models calibrated on the artefacts the
  installed FreeCAD, Gmsh, SU2, MATLAB, OpenModelica and OpenMDAO runs produced;
  they do not shell out to those binaries.
- The campaign metrics are what this implementation measures, not a reproduction
  of the manuscript's experimental tables.
