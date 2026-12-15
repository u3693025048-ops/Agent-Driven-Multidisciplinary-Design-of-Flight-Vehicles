"""根据 results/ 中的逐次调用数据生成论文风格对比图。"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm
from matplotlib.lines import Line2D
from matplotlib.patches import Patch

ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / "results"
FIGURES = ROOT / "figures"
FIGURES.mkdir(exist_ok=True)

from config import ALGOS, CASES  # noqa: E402
from functions import (  # noqa: E402
    disk,
    disk_con,
    paraboloid,
    rosenbrock,
)

# ---------------------------------------------------------------------------
# 全局样式
# ---------------------------------------------------------------------------
plt.rcParams.update(
    {
        "font.sans-serif": ["Microsoft YaHei", "SimHei", "DejaVu Sans"],
        "axes.unicode_minus": False,
        "figure.dpi": 130,
        "savefig.dpi": 220,
        "font.size": 10,
        "axes.titlesize": 11.5,
        "axes.labelsize": 10,
        "legend.fontsize": 8.2,
        "axes.grid": True,
        "grid.alpha": 0.22,
        "grid.linewidth": 0.6,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.edgecolor": "#444444",
        "axes.linewidth": 0.8,
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
    }
)

CASE_ORDER = ["paraboloid", "rosenbrock", "disk", "sellar"]
CASE_SHORT = {
    "paraboloid": "抛物面",
    "rosenbrock": "Rosenbrock",
    "disk": "圆域约束",
    "sellar": "Sellar MDO",
}
START_COLOR = "#222222"
OPT_COLOR = "#d62728"


# ---------------------------------------------------------------------------
# 数据读取
# ---------------------------------------------------------------------------
def load_summary() -> pd.DataFrame:
    df = pd.read_csv(RESULTS / "summary.csv")
    df["case"] = pd.Categorical(df["case"], categories=CASE_ORDER, ordered=True)
    df = df.sort_values(["case", "algo"], key=lambda s: s.map(_algo_rank) if s.name == "algo" else s)
    return df


def _algo_rank(name):
    order = list(ALGOS)
    return order.index(name) if name in order else 99


def load_run(case: str, algo: str) -> pd.DataFrame:
    return pd.read_csv(RESULTS / f"{case}__{ALGOS[algo]['file']}.csv")


def gap(df: pd.DataFrame, fstar: float, col: str = "fbest") -> np.ndarray:
    return np.maximum(df[col].to_numpy(dtype=float) - fstar, 1e-16)


# ---------------------------------------------------------------------------
# 绘图基础
# ---------------------------------------------------------------------------
def contour_paraboloid(ax, xlim, ylim, colorbar=False, fig=None):
    xs = np.linspace(xlim[0], xlim[1], 360)
    ys = np.linspace(ylim[0], ylim[1], 360)
    X, Y = np.meshgrid(xs, ys)
    Z = paraboloid(X, Y)
    levels = np.linspace(CASES["paraboloid"]["fstar"], np.percentile(Z, 96), 26)
    cf = ax.contourf(X, Y, Z, levels=levels, cmap="Blues", alpha=0.55, extend="max")
    ax.contour(X, Y, Z, levels=levels[::3], colors="#5b7fa6", linewidths=0.38, alpha=0.5)
    if colorbar and fig is not None:
        cb = fig.colorbar(cf, ax=ax, fraction=0.042, pad=0.015)
        cb.set_label("目标函数 $f(x,y)$", fontsize=8)
        cb.ax.tick_params(labelsize=7)
    return cf


def contour_rosenbrock(ax, xlim, ylim, colorbar=False, fig=None):
    xs = np.linspace(xlim[0], xlim[1], 420)
    ys = np.linspace(ylim[0], ylim[1], 420)
    X, Y = np.meshgrid(xs, ys)
    Z = np.maximum(rosenbrock(X, Y), 1e-8)
    levels = np.logspace(-6, 3, 31)
    ax.contourf(
        X, Y, Z, levels=levels, norm=LogNorm(vmin=1e-6, vmax=1e3),
        cmap="Blues", alpha=0.28, extend="both",
    )
    ax.contour(
        X, Y, Z, levels=levels, colors="#7f97ad",
        linewidths=0.45, alpha=0.75,
    )
    xv = np.linspace(-np.sqrt(2.0), np.sqrt(2.0), 200)
    ax.plot(xv, xv ** 2, color="#555555", lw=0.9, ls=":", alpha=0.8,
            label="谷底 $y=x^2$")
    return None


def contour_disk(ax, xlim, ylim, colorbar=False, fig=None):
    xs = np.linspace(xlim[0], xlim[1], 320)
    ys = np.linspace(ylim[0], ylim[1], 320)
    X, Y = np.meshgrid(xs, ys)
    Z = disk(X, Y)
    levels = np.linspace(0.0, np.percentile(Z, 98), 24)
    cf = ax.contourf(X, Y, Z, levels=levels, cmap="Blues", alpha=0.55, extend="max")
    ax.contour(X, Y, Z, levels=levels[::3], colors="#5b7fa6", linewidths=0.35, alpha=0.45)

    # 不可行域着色 + 约束边界
    C = disk_con(X, Y)
    ax.contourf(X, Y, (C > 0).astype(float), levels=[0.5, 1.5], colors=["#d9d9d9"], alpha=0.72)
    ax.contour(X, Y, C, levels=[0.0], colors="k", linewidths=1.4, linestyles="--")
    if colorbar and fig is not None:
        cb = fig.colorbar(cf, ax=ax, fraction=0.042, pad=0.015)
        cb.set_label("目标函数 $f(x,y)$", fontsize=8)
        cb.ax.tick_params(labelsize=7)
    return cf


def draw_start_opt(ax, start, opt, label_start=True, label_opt=True):
    ax.scatter(
        [start[0]], [start[1]], marker="*", s=210, facecolor="white",
        edgecolor=START_COLOR, linewidth=1.1, zorder=12,
        label="起点" if label_start else None,
    )
    ax.scatter(
        [opt[0]], [opt[1]], marker="*", s=230, color=OPT_COLOR,
        edgecolor="white", linewidth=0.7, zorder=13,
        label="最优解" if label_opt else None,
    )


def draw_local_path(ax, df, algo, lw=1.5):
    color = ALGOS[algo]["color"]
    ax.plot(df["x"], df["y"], color=color, lw=lw, alpha=0.95, zorder=5,
            label=ALGOS[algo]["cn"])
    n = len(df)
    step = max(1, n // 14)
    ax.scatter(df["x"].to_numpy()[::step], df["y"].to_numpy()[::step],
               s=17, color=color, edgecolor="white", linewidth=0.35, zorder=6)


def draw_global_path(ax, df, algo):
    color = ALGOS[algo]["color"]
    ax.scatter(df["x"], df["y"], s=7, color=color, alpha=0.13,
               edgecolor="none", zorder=3)
    ax.plot(df["xbest"], df["ybest"], color=color, lw=1.7, alpha=0.95,
            ls=(0, (4, 2)), marker="o", ms=2.8,
            markevery=max(1, len(df) // 12), zorder=6,
            label=ALGOS[algo]["cn"])


def draw_convergence(ax, df, algo, fstar, lw=1.8, label_evals=True):
    color = ALGOS[algo]["color"]
    label = ALGOS[algo]["cn"]
    if label_evals:
        label += f"（{len(df)} 次）"
    ax.semilogy(df["eval"], gap(df, fstar), color=color, lw=lw, label=label)


def style_conv_axis(ax, max_eval, ylo=1e-14, yhi=2e1, fstar_line=True):
    ax.set_xlim(1, max_eval * 1.03)
    ax.set_ylim(ylo, yhi)
    ax.set_xlabel("模型调用次数")
    ax.set_ylabel(r"最优目标间隙 $f_{\mathrm{best}}-f^*$")
    if fstar_line:
        ax.axhline(1e-6, color="#888888", ls=":", lw=0.8, zorder=0)


def panel_tag(ax, text):
    ax.text(0.015, 0.975, text, transform=ax.transAxes, ha="left", va="top",
            fontsize=10.5, fontweight="bold",
            bbox=dict(boxstyle="round,pad=0.22", fc="white", ec="none", alpha=0.8))


# ---------------------------------------------------------------------------
# 图 1：抛物面
# ---------------------------------------------------------------------------
def fig_paraboloid(summary: pd.DataFrame):
    case = CASES["paraboloid"]
    xlim, ylim = case["xlim"], case["ylim"]
    algos_local = ["SLSQP", "L-BFGS-B", "Nelder-Mead", "COBYLA", "Powell"]
    algos_global = ["GA", "DE"]

    fig = plt.figure(figsize=(13.6, 9.4), layout="constrained")
    gs = fig.add_gridspec(2, 2, height_ratios=[1.12, 1.0])
    ax1, ax2 = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[0, 1])
    ax3, ax4 = fig.add_subplot(gs[1, 0]), fig.add_subplot(gs[1, 1])

    contour_paraboloid(ax1, xlim, ylim, colorbar=True, fig=fig)
    for algo in algos_local:
        draw_local_path(ax1, load_run("paraboloid", algo), algo)
    draw_start_opt(ax1, case["start"], case["xstar"])
    ax1.set_xlim(*xlim); ax1.set_ylim(*ylim)
    ax1.set_xlabel("$x$"); ax1.set_ylabel("$y$")
    ax1.set_title("(a) 局部算法与无导数算法的搜索路径")
    ax1.legend(loc="upper left", ncol=1, framealpha=0.92)
    panel_tag(ax1, "局部")

    contour_paraboloid(ax2, xlim, ylim)
    for algo in algos_global:
        draw_global_path(ax2, load_run("paraboloid", algo), algo)
    draw_start_opt(ax2, case["start"], case["xstar"], label_start=False, label_opt=False)
    ax2.set_xlim(*xlim); ax2.set_ylim(*ylim)
    ax2.set_xlabel("$x$"); ax2.set_ylabel("$y$")
    ax2.set_title("(b) 全局算法的采样点与最优个体轨迹")
    ax2.legend(loc="upper left", framealpha=0.92)
    ax2.text(0.98, 0.03, "浅色点：视野内的采样点", transform=ax2.transAxes,
             ha="right", va="bottom", fontsize=8, color="#555555")
    panel_tag(ax2, "全局")

    for algo in algos_local:
        draw_convergence(ax3, load_run("paraboloid", algo), algo, case["fstar"])
    style_conv_axis(ax3, 260, ylo=1e-14, yhi=5e1)
    ax3.set_title("(c) 局部算法收敛过程")
    ax3.legend(loc="lower left", framealpha=0.92)
    panel_tag(ax3, "收敛")

    for algo in algos_global:
        draw_convergence(ax4, load_run("paraboloid", algo), algo, case["fstar"])
    style_conv_axis(ax4, 8100, ylo=1e-14, yhi=1e3)
    ax4.set_title("(d) 全局算法收敛过程")
    ax4.legend(loc="lower left", framealpha=0.92)
    panel_tag(ax4, "收敛")

    fig.suptitle("图 1  抛物面函数：优化路径与最优目标收敛曲线", fontsize=14, fontweight="bold")
    path = FIGURES / "fig1_paraboloid.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


# ---------------------------------------------------------------------------
# 图 2：Rosenbrock
# ---------------------------------------------------------------------------
def fig_rosenbrock(summary: pd.DataFrame):
    case = CASES["rosenbrock"]
    xlim, ylim = case["xlim"], case["ylim"]
    algos = case["algos"]

    fig = plt.figure(figsize=(13.2, 5.3), layout="constrained")
    gs = fig.add_gridspec(1, 2, width_ratios=[1.05, 1.0])
    ax1, ax2 = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[0, 1])

    contour_rosenbrock(ax1, xlim, ylim)
    for algo in algos:
        df = load_run("rosenbrock", algo)
        if algo in ("SLSQP", "L-BFGS-B", "Nelder-Mead"):
            draw_local_path(ax1, df, algo)
        else:
            draw_global_path(ax1, df, algo)
    draw_start_opt(ax1, case["start"], case["xstar"])
    ax1.set_xlim(*xlim); ax1.set_ylim(*ylim)
    ax1.set_xlabel("$x$"); ax1.set_ylabel("$y$")
    ax1.set_title("(a) 算法在香蕉谷中的搜索路径")
    ax1.legend(loc="upper left", framealpha=0.92)
    panel_tag(ax1, "路径")

    for algo in algos:
        draw_convergence(ax2, load_run("rosenbrock", algo), algo, case["fstar"])
    style_conv_axis(ax2, 2100, ylo=1e-14, yhi=1e3)
    ax2.set_xscale("log")
    ax2.set_xlim(1, 3000)
    ax2.set_xlabel("模型调用次数（对数坐标）")
    ax2.set_title("(b) 最优目标间隙收敛曲线（横轴对数）")
    ax2.legend(loc="lower left", framealpha=0.92)
    panel_tag(ax2, "收敛")

    fig.suptitle("图 2  Rosenbrock 函数：狭长弯曲谷底中的搜索与收敛", fontsize=14, fontweight="bold")
    path = FIGURES / "fig2_rosenbrock.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


# ---------------------------------------------------------------------------
# 图 3：圆域约束
# ---------------------------------------------------------------------------
def fig_disk(summary: pd.DataFrame):
    case = CASES["disk"]
    xlim, ylim = (-0.25, 2.25), (-0.25, 2.25)
    algos = case["algos"]

    fig = plt.figure(figsize=(15.0, 4.9), layout="constrained")
    gs = fig.add_gridspec(1, 3, width_ratios=[1.1, 1.0, 1.0])
    ax1, ax2, ax3 = [fig.add_subplot(gs[0, i]) for i in range(3)]

    contour_disk(ax1, xlim, ylim, colorbar=True, fig=fig)
    for algo in algos:
        draw_local_path(ax1, load_run("disk", algo), algo)
    draw_start_opt(ax1, case["start"], case["xstar"])
    ax1.set_xlim(*xlim); ax1.set_ylim(*ylim)
    ax1.set_xlabel("$x$"); ax1.set_ylabel("$y$")
    ax1.set_title("(a) 可行域、约束边界与搜索路径")
    ax1.legend(loc="upper left", framealpha=0.92)
    ax1.annotate("可行域", xy=(0.55, 0.12), fontsize=9,
                 color="#1f4e79", ha="center")
    ax1.annotate("不可行域", xy=(1.65, 1.65), fontsize=9, color="#555555", ha="center")
    panel_tag(ax1, "路径")

    for algo in algos:
        draw_convergence(ax2, load_run("disk", algo), algo, case["fstar"])
    style_conv_axis(ax2, 90, ylo=1e-14, yhi=5e0)
    ax2.set_xscale("log")
    ax2.set_xlim(1, 100)
    ax2.set_title("(b) 目标函数收敛")
    ax2.legend(loc="lower left", framealpha=0.92)
    panel_tag(ax2, "收敛")

    for algo in algos:
        df = load_run("disk", algo)
        viol = np.maximum(df["con"].to_numpy(dtype=float), 1e-16)
        ax3.semilogy(df["eval"], viol, color=ALGOS[algo]["color"], lw=1.8,
                     label=f"{ALGOS[algo]['cn']}（{len(df)} 次）")
    ax3.axhline(1e-6, color="#888888", ls=":", lw=0.8)
    ax3.set_xlim(1, 90)
    ax3.set_ylim(1e-16, 1e2)
    ax3.set_xlabel("模型调用次数")
    ax3.set_ylabel(r"约束违反量 $\max(g,0)$")
    ax3.set_title("(c) 约束满足过程")
    ax3.legend(loc="upper right", framealpha=0.92)
    panel_tag(ax3, "可行性")

    fig.suptitle("图 3  圆域约束二次规划：约束边界处的寻优与约束违反收敛", fontsize=14, fontweight="bold")
    path = FIGURES / "fig3_constrained_disk.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


# ---------------------------------------------------------------------------
# 图 4：Sellar
# ---------------------------------------------------------------------------
def fig_sellar(summary: pd.DataFrame):
    case = CASES["sellar"]
    algos = case["algos"]

    fig = plt.figure(figsize=(13.2, 5.2), layout="constrained")
    gs = fig.add_gridspec(1, 2, width_ratios=[1.0, 1.15])
    ax1, ax2 = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[0, 1])

    for algo in algos:
        draw_convergence(ax1, load_run("sellar", algo), algo, case["fstar"])
    style_conv_axis(ax1, 34, ylo=1e-12, yhi=5e1)
    ax1.set_title("(a) 目标函数最优间隙")
    ax1.legend(loc="lower left", framealpha=0.92)
    panel_tag(ax1, "收敛")

    var_colors = {"z1": "#1f4e79", "z2": "#e07b00", "x": "#2e8b57"}
    var_labels = {"z1": "$z_1$", "z2": "$z_2$", "x": "$x$"}
    for algo in algos:
        df = load_run("sellar", algo)
        ls = "-" if algo == "SLSQP" else "--"
        alpha = 1.0 if algo == "SLSQP" else 0.75
        for var in ("z1", "z2", "x"):
            ax2.plot(df["eval"], df[var], ls, color=var_colors[var], lw=1.7,
                     alpha=alpha, drawstyle="steps-post",
                     label=f"{var_labels[var]}（{algo}）")
    ax2.set_xlim(1, 34)
    ax2.set_xlabel("模型调用次数")
    ax2.set_ylabel("设计变量取值")
    ax2.set_title("(b) 设计变量轨迹（实线 SLSQP，虚线 COBYLA）")
    ax2.legend(loc="upper right", ncol=2, framealpha=0.92, fontsize=7.6)
    panel_tag(ax2, "$z_1,z_2,x$")

    fig.suptitle("图 4  Sellar 多学科优化：目标函数与设计变量收敛", fontsize=14, fontweight="bold")
    path = FIGURES / "fig4_sellar.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


# ---------------------------------------------------------------------------
# 图 5：汇总
# ---------------------------------------------------------------------------
def fig_summary(summary: pd.DataFrame):
    order = []
    for case in CASE_ORDER:
        for algo in CASES[case]["algos"]:
            order.append((case, algo))
    rows = []
    for case, algo in order:
        rec = summary[(summary["case"].astype(str) == case) & (summary["algo"] == algo)]
        if len(rec) == 0:
            continue
        rows.append(rec.iloc[0])
    df = pd.DataFrame(rows)
    labels = [f"{CASE_SHORT[c]} | {a}" for c, a in zip(df["case"], df["algo"])]
    y = np.arange(len(df))
    colors = [ALGOS[a]["color"] for a in df["algo"]]

    fig = plt.figure(figsize=(13.4, 8.2), layout="constrained")
    gs = fig.add_gridspec(1, 2, width_ratios=[1.0, 1.0])
    ax1, ax2 = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[0, 1])

    evals = df["evals"].to_numpy(dtype=float)
    ax1.barh(y, evals, color=colors, height=0.68, alpha=0.9)
    ax1.set_xscale("log")
    ax1.set_xlim(5, 1.5e4)
    ax1.set_yticks(y)
    ax1.set_yticklabels(labels, fontsize=8)
    ax1.invert_yaxis()
    ax1.set_xlabel("模型调用次数（对数坐标）")
    ax1.set_title("(a) 达到终止条件所需的模型调用次数")
    for yi, v in zip(y, evals):
        ax1.text(v * 1.08, yi, f"{int(v)}", va="center", fontsize=7.5, color="#333333")
    ax1.grid(axis="x", which="both")

    err = np.maximum(df["abs_err"].to_numpy(dtype=float), 1e-16)
    err_plot = np.maximum(err, 3e-16)
    ax2.barh(y, err_plot, left=1e-17, color=colors, height=0.68, alpha=0.9)
    ax2.set_xscale("log")
    ax2.set_xlim(1e-16, 1e1)
    ax2.set_yticks(y)
    ax2.set_yticklabels([])
    ax2.invert_yaxis()
    ax2.set_xlabel(r"最终目标误差 $|f-f^*|$（对数坐标）")
    ax2.set_title("(b) 终止时的目标函数误差")
    for yi, v in zip(y, err):
        txt = "≈0" if v < 1e-15 else f"{v:.1e}"
        ax2.text(max(v, 3e-16) * 1.18, yi, txt, va="center", fontsize=7.2, color="#333333")
    ax2.grid(axis="x", which="both")

    # 算例分隔线
    boundaries = []
    last = None
    for i, c in enumerate(df["case"].astype(str)):
        if last is not None and c != last:
            boundaries.append(i - 0.5)
        last = c
    for ax in (ax1, ax2):
        for b in boundaries:
            ax.axhline(b, color="#999999", lw=0.8, ls="-", alpha=0.7)

    fig.suptitle("图 5  15 组优化运行的模型调用次数与最终误差汇总", fontsize=14, fontweight="bold")
    path = FIGURES / "fig5_summary.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


def main():
    summary = load_summary()
    paths = [
        fig_paraboloid(summary),
        fig_rosenbrock(summary),
        fig_disk(summary),
        fig_sellar(summary),
        fig_summary(summary),
    ]
    for p in paths:
        print(f"saved {p}")


if __name__ == "__main__":
    main()
