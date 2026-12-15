# Run the dependency-light paper experiments from the package root.
# Usage:  powershell -ExecutionPolicy Bypass -File run_core.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Need($name) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "$name not found on PATH"
    }
}

Need node
Need python

$steps = @(
    @("library_sim (experience library + gates)", "node code/exp/library_sim.mjs"),
    @("evolution_ablation (Table 6/7)", "python code/exp/evolution_ablation.py"),
    @("e1_conditions (53-condition pool)", "node code/exp/e1_conditions.mjs"),
    @("e2_optimize (Figure 14)", "node code/exp/e2_optimize.mjs"),
    @("e3_arms (arm comparison)", "node code/exp/e3_arms.mjs"),
    @("e4_ablation (orchestration ablation)", "node code/exp/e4_ablation.mjs"),
    @("e7_maps (coupling maps)", "node code/exp/e7_maps.mjs"),
    @("e8_gap (held-out transfer)", "node code/exp/e8_gap.mjs")
)

foreach ($s in $steps) {
    Write-Host ""
    Write-Host "=== $($s[0]) ===" -ForegroundColor Cyan
    Invoke-Expression $s[1]
    if ($LASTEXITCODE -ne 0) { throw "step failed: $($s[0])" }
}

Write-Host ""
Write-Host "All core experiments finished. Outputs are in code/exp/out/." -ForegroundColor Green
