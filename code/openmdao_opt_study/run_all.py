"""一键运行：先做优化仿真，再生成全部图表。"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main():
    subprocess.check_call([sys.executable, str(ROOT / "run_study.py")], cwd=ROOT)
    subprocess.check_call([sys.executable, str(ROOT / "plot_results.py")], cwd=ROOT)


if __name__ == "__main__":
    main()
