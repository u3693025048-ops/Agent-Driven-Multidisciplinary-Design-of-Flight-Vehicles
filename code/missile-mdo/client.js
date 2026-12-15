/**
 * Missile MDO orchestration panel — Client half.
 *
 * Registers a Conversation View that renders the nine-module multidisciplinary
 * workflow panel and the dynamic orchestration controller. State is read from
 * `GET /api/missile-mdo/state`, which the Host half of this bundle serves.
 */

window.__ModuleLoader__.load({
  id: '@local/missile-mdo',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback } = React

    const NS = 'missile-mdo'
    const ENDPOINT = '/api/missile-mdo/state'
    const POLL_MS = 1500

    const EN = {
      title: 'OpenMDAO multidisciplinary workflow orchestration',
      subtitle: 'Multidisciplinary workflow in DeepSeek Harness',
      tagline: 'Design · Couple · Optimize · Converge',
      view: 'MDO orchestration',
      coupling: 'Coupling relations',
      couplingSub: 'From → To / exchanged data',
      controller: 'Dynamic orchestration controller',
      controllerSub: 'Orchestrate · Schedule · Monitor · Adapt',
      constraints: 'Binding coupling constraints',
      constraintsSub: 'g ≤ 0 feasible · φd design-space · φz process-space',
      status: 'Orchestration status',
      ready: 'Ready',
      running: 'Running',
      completed: 'Completed',
      failed: 'Failed',
      stage: 'Stage',
      decision: 'Decision',
      budget: 'Budget',
      patches: 'Patches',
      arm: 'Arm',
      fidelity: 'Fidelity',
      iteration: 'Iteration',
      offline: 'Panel host unreachable — retrying',
      idle: 'No evaluation yet. Ask the agent to run a campaign.',
      design: 'Design problem',
      structure: 'Structure',
      geometry: 'Geometry',
      mesh: 'Mesh',
      aerodynamics: 'Aerodynamics',
      propulsion: 'Propulsion',
      trajectory: 'Trajectory (6-DOF)',
      gnc: 'Guidance & control',
      optimization: 'MDO optimization',
      c1: 'Bending frequency',
      c2: 'Actuator free play',
      c3: 'Trim authority',
      c4: 'Static margin',
      c5: 'Time-scale separation',
      c6: 'Thrust misalignment',
      phiD: 'φd',
      phiZ: 'φz',
      weight: 'w',
      margin: 'margin',
      value: 'value',
      language: 'Language',
      langEn: 'English',
      langZh: '中文',
      history: 'Orchestration history',
      historySub: 'Every recorded decision, newest last',
      emptyHistory: 'No decision recorded yet.',
      colTime: 'Time',
      colIter: 'Iter',
      colAction: 'Action',
      colPatch: 'Patch',
      colCheck: 'Verification',
      executed: 'executed',
      pending: 'pending',
      noPatch: '—',
      clean: 'clean',
    }

    const ZH = {
      title: 'OpenMDAO 多学科工作流编排',
      subtitle: 'DeepSeek Harness 中的多学科工作流',
      tagline: '设计 · 耦合 · 优化 · 收敛',
      view: 'MDO 编排面板',
      coupling: '耦合关系',
      couplingSub: '自 → 至 / 交换的数据',
      controller: '动态编排控制器',
      controllerSub: '编排 · 调度 · 监控 · 自适应',
      constraints: '起约束作用的耦合约束',
      constraintsSub: 'g ≤ 0 可行 · φd 设计空间 · φz 过程空间',
      status: '编排状态',
      ready: '就绪',
      running: '运行中',
      completed: '已完成',
      failed: '失败',
      stage: '阶段',
      decision: '决策',
      budget: '预算',
      patches: '补丁',
      arm: '方案',
      fidelity: '保真度',
      iteration: '迭代',
      offline: '面板宿主不可达——正在重试',
      idle: '尚无评估结果。请在会话中让智能体运行一次设计活动。',
      design: '设计问题',
      structure: '结构',
      geometry: '几何',
      mesh: '网格',
      aerodynamics: '气动',
      propulsion: '推进',
      trajectory: '弹道（六自由度）',
      gnc: '制导与控制',
      optimization: 'MDO 优化',
      c1: '一阶弯曲频率',
      c2: '舵机空回',
      c3: '配平权限',
      c4: '静稳定余量',
      c5: '时标分离',
      c6: '推力偏心',
      phiD: 'φd',
      phiZ: 'φz',
      weight: 'w',
      margin: '余量',
      value: '取值',
      language: '语言',
      langEn: 'English',
      langZh: '中文',
      history: '编排历史记录',
      historySub: '每一次被记录的决策，最新的在最后',
      emptyHistory: '还没有记录任何决策。',
      colTime: '时间',
      colIter: '迭代',
      colAction: '动作',
      colPatch: '补丁',
      colCheck: '校验',
      executed: '已执行',
      pending: '待执行',
      noPatch: '—',
      clean: '无异常',
    }

    const MODULE_KEY = {
      design: 'design',
      structure: 'structure',
      geometry: 'geometry',
      mesh: 'mesh',
      aero: 'aerodynamics',
      propulsion: 'propulsion',
      trajectory: 'trajectory',
      gnc: 'gnc',
      optimization: 'optimization',
    }

    const C_KEY = {
      C1: 'c1', C2: 'c2', C3: 'c3', C4: 'c4', C5: 'c5', C6: 'c6',
    }

    /** Colour of one status through theme tokens only. */
    function statusColor(status) {
      if (status === 'completed') return 'var(--dsw-alias-state-success-primary)'
      if (status === 'running') return 'var(--dsw-alias-brand-primary)'
      if (status === 'failed') return 'var(--dsw-alias-state-error-primary)'
      return 'var(--dsw-alias-state-idle-primary)'
    }

    function dot(status) {
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'inline-block',
          width: 7,
          height: 7,
          borderRadius: 999,
          background: statusColor(status),
          boxShadow: status === 'running'
            ? '0 0 0 3px color-mix(in srgb, ' + statusColor(status) + ' 22%, transparent)'
            : 'none',
          flex: '0 0 auto',
        },
      })
    }

    function chip(text, tone) {
      return h('span', {
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '2px 8px',
          borderRadius: 999,
          fontSize: 11,
          lineHeight: '16px',
          color: tone ?? 'var(--dsw-alias-label-secondary)',
          border: '1px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-2)',
          whiteSpace: 'nowrap',
        },
      }, text)
    }

    function bar(fraction, tone) {
      const width = Math.max(0, Math.min(1, fraction)) * 100
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'block',
          height: 4,
          borderRadius: 999,
          background: 'var(--dsw-alias-bg-layer-2)',
          overflow: 'hidden',
        },
      }, h('span', {
        style: {
          display: 'block',
          width: width + '%',
          height: '100%',
          background: tone,
          borderRadius: 999,
        },
      }))
    }

    /** One module card of the 3 × 3 grid. */
    function moduleCard(m, t) {
      const label = t(MODULE_KEY[m.id] ?? 'design') || m.name
      const failed = m.status === 'failed'
      return h('div', {
        key: m.id,
        style: {
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          padding: '10px 12px 11px',
          borderRadius: 10,
          border: '1px solid '
            + (failed ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-border-l1)'),
          background: 'var(--dsw-alias-bg-layer-1)',
          minWidth: 0,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
        h('span', {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 18,
            height: 18,
            borderRadius: 999,
            fontSize: 10,
            fontWeight: 600,
            color: 'var(--dsw-alias-label-secondary)',
            background: 'var(--dsw-alias-bg-layer-2)',
            flex: '0 0 auto',
          },
        }, String(m.stage)),
        h('span', {
          style: {
            fontSize: 13,
            fontWeight: 600,
            color: 'var(--dsw-alias-label-primary)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
          },
          title: m.role,
        }, label),
        h('span', { style: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5 } },
          m.protected ? chip('protected', 'var(--dsw-alias-state-warn-primary)') : null,
          chip(m.level, 'var(--dsw-alias-label-secondary)'))),
      h('div', {
        style: {
          fontSize: 11,
          color: 'var(--dsw-alias-label-secondary)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
        title: (m.tools ?? []).join(' + '),
      }, (m.tools ?? []).join(' + ')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 } },
        dot(m.status),
        h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          t(m.status)),
        m.metric
          ? h('span', {
            style: {
              marginLeft: 'auto',
              fontSize: 11,
              color: 'var(--dsw-alias-label-primary)',
              fontVariantNumeric: 'tabular-nums',
            },
          }, m.metric.label + ' ' + m.metric.value)
          : null))
    }

    /** One relation row. */
    function relationRow(r, t, modules) {
      const byId = {}
      for (const m of modules ?? []) byId[m.id] = m
      const from = byId[r.from] ? (t(MODULE_KEY[r.from]) || byId[r.from].name) : r.from
      const to = byId[r.to] ? (t(MODULE_KEY[r.to]) || byId[r.to].name) : r.to
      const loop = r.kind === 'loop'
      return h('div', {
        key: r.id,
        style: {
          display: 'grid',
          gridTemplateColumns: '18ch 1fr',
          gap: 8,
          alignItems: 'baseline',
          padding: '3px 0',
          borderBottom: '1px dashed var(--dsw-alias-border-l1)',
        },
      },
      h('span', {
        style: {
          fontSize: 11,
          color: loop ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-secondary)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
      }, (loop ? '⇄ ' : '') + from + ' → ' + to),
      h('span', {
        style: {
          fontSize: 11,
          color: 'var(--dsw-alias-label-secondary)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
      }, r.label + '  ·  ' + r.detail))
    }

    /** One controller phase. */
    function phaseCard(p) {
      return h('div', {
        key: p.id,
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          padding: '9px 11px',
          borderRadius: 9,
          border: '1px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-1)',
          minWidth: 0,
        },
      },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
        dot(p.state.toLowerCase()),
        h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, p.title),
        h('span', {
          style: { marginLeft: 'auto', fontSize: 10, color: 'var(--dsw-alias-label-secondary)' },
        }, p.state)),
      ...(p.actions ?? []).map((a, i) => h('div', {
        key: i,
        style: { display: 'flex', gap: 6, alignItems: 'baseline', fontSize: 11 },
      },
      h('span', {
        style: {
          width: 5,
          height: 5,
          borderRadius: 999,
          marginTop: 5,
          flex: '0 0 auto',
          background: a.done
            ? 'var(--dsw-alias-state-success-primary)'
            : 'var(--dsw-alias-border-l2)',
        },
      }),
      h('span', { style: { minWidth: 0 } },
        h('span', { style: { color: 'var(--dsw-alias-label-primary)' } }, a.title),
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, ' — ' + a.detail)))))
    }

    /** One constraint row of the table. */
    function constraintRow(c, t) {
      const feasible = c.g <= 0
      return h('tr', { key: c.id },
        h('td', { style: cellStyle }, c.id),
        h('td', { style: { ...cellStyle, textAlign: 'left' } },
          (t(C_KEY[c.id]) || c.name) + (c.binding ? ' •' : '')),
        h('td', { style: numeric }, Number(c.value).toFixed(3) + ' ' + (c.unit ?? '')),
        h('td', {
          style: {
            ...numeric,
            color: feasible
              ? 'var(--dsw-alias-state-success-primary)'
              : 'var(--dsw-alias-state-error-primary)',
          },
        }, Number(c.g).toFixed(3)),
        h('td', { style: { ...cellStyle, width: 84 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 5 } },
            h('span', { style: { ...barWrap } }, bar(c.phiD, 'var(--dsw-alias-brand-primary)')),
            h('span', { style: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)', width: 28 } },
              Number(c.phiD).toFixed(2)))),
        h('td', { style: { ...cellStyle, width: 84 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 5 } },
            h('span', { style: { ...barWrap } }, bar(c.phiZ, 'var(--dsw-alias-state-warn-primary)')),
            h('span', { style: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)', width: 28 } },
              Number(c.phiZ).toFixed(2)))))
    }

    const cellStyle = {
      padding: '4px 8px',
      fontSize: 11,
      color: 'var(--dsw-alias-label-secondary)',
      borderBottom: '1px solid var(--dsw-alias-border-l1)',
      whiteSpace: 'nowrap',
    }
    const numeric = {
      ...cellStyle,
      textAlign: 'right',
      fontVariantNumeric: 'tabular-nums',
      color: 'var(--dsw-alias-label-primary)',
    }
    const barWrap = { flex: '1 1 auto', minWidth: 24 }

    const DICTS = { en: EN, zh: ZH }
    const LANG_KEY = 'missile-mdo.lang'

    /** The panel's own two-mode language switch, independent of the app locale. */
    function initialLanguage(appLocale) {
      try {
        const saved = window.localStorage.getItem(LANG_KEY)
        if (saved === 'en' || saved === 'zh') return saved
      } catch { /* storage disabled */ }
      if (typeof appLocale === 'string' && appLocale.toLowerCase().startsWith('zh')) return 'zh'
      return 'en'
    }

    /** The panel. */
    function Panel(props) {
      const [lang, setLang] = useState(() => initialLanguage(props.localeActive))
      const t = useCallback(
        (key) => (DICTS[lang] && DICTS[lang][key]) || EN[key] || key,
        [lang],
      )
      const chooseLang = useCallback((next) => {
        setLang(next)
        try { window.localStorage.setItem(LANG_KEY, next) } catch { /* storage disabled */ }
      }, [])
      const [snap, setSnap] = useState(null)
      const [offline, setOffline] = useState(false)
      const timer = useRef(null)

      const load = useCallback(async () => {
        try {
          const response = await fetch(ENDPOINT, { headers: { accept: 'application/json' } })
          if (!response.ok) throw new Error('status ' + response.status)
          const next = await response.json()
          setSnap(next)
          setOffline(false)
        } catch {
          setOffline(true)
        }
      }, [])

      useEffect(() => {
        load()
        timer.current = window.setInterval(load, POLL_MS)
        return () => {
          if (timer.current) window.clearInterval(timer.current)
        }
      }, [load])

      const controller = snap?.controller
      const modules = snap?.modules ?? []
      const relations = snap?.relations ?? []
      const constraints = snap?.constraints ?? []
      const history = snap?.audit?.history ?? []
      const decision = controller?.decision ?? {}
      const actionColor = decision.action === 'continue'
        ? 'var(--dsw-alias-state-success-primary)'
        : decision.action === 'terminate'
          ? 'var(--dsw-alias-state-error-primary)'
          : 'var(--dsw-alias-state-warn-primary)'

      return h('div', {
        style: {
          height: '100%',
          overflow: 'auto',
          padding: '18px 22px 28px',
          background: 'var(--dsw-alias-bg-base)',
          color: 'var(--dsw-alias-label-primary)',
          fontFamily: 'inherit',
        },
      },
      // ---- header ----
      h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' } },
        h('div', { style: { minWidth: 0 } },
          h('div', { style: { fontSize: 17, fontWeight: 650, letterSpacing: '-0.01em' } },
            snap?.arch?.title ?? t('title')),
          h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } },
            snap?.arch?.subtitle ?? t('subtitle')),
          h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 3 } },
            snap?.arch?.tagline ?? t('tagline'))),
        h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
          h('span', {
            role: 'group',
            'aria-label': t('language'),
            style: {
              display: 'inline-flex',
              border: '1px solid var(--dsw-alias-border-l1)',
              borderRadius: 999,
              overflow: 'hidden',
              background: 'var(--dsw-alias-bg-layer-2)',
            },
          },
          ...['en', 'zh'].map((code) => h('button', {
            key: code,
            type: 'button',
            onClick: () => chooseLang(code),
            'aria-pressed': lang === code,
            title: code === 'en' ? t('langEn') : t('langZh'),
            style: {
              appearance: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '3px 10px',
              fontSize: 11,
              fontFamily: 'inherit',
              lineHeight: '16px',
              color: lang === code
                ? 'var(--dsw-alias-bg-base)'
                : 'var(--dsw-alias-label-secondary)',
              background: lang === code
                ? 'var(--dsw-alias-brand-primary)'
                : 'transparent',
            },
          }, code === 'en' ? 'EN' : '中文'))),
          controller ? chip(t('arm') + ' ' + controller.arm + ' · ' + controller.armName) : null,
          controller ? chip(t('fidelity') + ' ' + controller.sigma) : null,
          controller ? chip(t('iteration') + ' ' + controller.iteration) : null,
          chip('rev ' + (snap?.rev ?? 0)))),

      offline
        ? h('div', {
          style: {
            marginTop: 10,
            fontSize: 11,
            color: 'var(--dsw-alias-state-warn-primary)',
          },
        }, t('offline'))
        : null,

      !snap
        ? h('div', { style: { marginTop: 16, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, t('idle'))
        : null,

      // ---- module grid ----
      h('div', {
        style: {
          marginTop: 14,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 3fr) minmax(240px, 1.1fr)',
          gap: 16,
          alignItems: 'start',
        },
      },
      h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 10,
        },
      }, ...modules.map((m) => moduleCard(m, t))),

      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
        h('div', {
          style: {
            border: '1px solid var(--dsw-alias-border-l1)',
            borderRadius: 10,
            background: 'var(--dsw-alias-bg-layer-1)',
            padding: '10px 12px',
          },
        },
        h('div', { style: { fontSize: 12, fontWeight: 600 } }, t('coupling')),
        h('div', { style: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)', marginBottom: 6 } },
          t('couplingSub')),
        ...relations.map((r) => relationRow(r, t, modules))),

        // orchestration status legend
        h('div', {
          style: {
            border: '1px solid var(--dsw-alias-border-l1)',
            borderRadius: 10,
            background: 'var(--dsw-alias-bg-layer-1)',
            padding: '10px 12px',
          },
        },
        h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 } }, t('status')),
        h('div', { style: { display: 'flex', gap: 12, flexWrap: 'wrap' } },
          ...['ready', 'running', 'completed'].map((k) => h('span', {
            key: k,
            style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
          }, dot(k), t(k)))),
        controller
          ? h('div', {
            style: {
              marginTop: 8,
              paddingTop: 8,
              borderTop: '1px solid var(--dsw-alias-border-l1)',
              display: 'grid',
              gap: 3,
              fontSize: 11,
              color: 'var(--dsw-alias-label-secondary)',
            },
          },
          h('div', null, t('decision') + ': ',
            h('b', { style: { color: actionColor } }, String(decision.action ?? '—').toUpperCase()),
            '  pd ' + Number(decision.pd ?? 0).toFixed(2) + ' / pz ' + Number(decision.pz ?? 0).toFixed(2)),
          h('div', null, 'θe ' + Number(decision.thetaE ?? 0).toFixed(2)
            + '   θp ' + Number(decision.thetaP ?? 0).toFixed(2)),
          h('div', null, t('patches') + ' ' + (controller.patches ?? 0)
            + '   ·   ' + t('budget') + ' ' + Math.round(controller.budgetRemaining ?? 0)
            + '/' + Math.round(controller.budgetTotal ?? 0)) + ' L1-eq')
          : null))),

      // ---- controller ----
      h('div', { style: { marginTop: 16 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 } },
          h('span', { style: { fontSize: 13, fontWeight: 650 } },
            controller?.name ?? t('controller')),
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            controller?.subtitle ?? t('controllerSub'))),
        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 10,
          },
        }, ...(controller?.phases ?? []).map(phaseCard))),

      // ---- constraints ----
      constraints.length > 0
        ? h('div', { style: { marginTop: 16 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 } },
            h('span', { style: { fontSize: 13, fontWeight: 650 } }, t('constraints')),
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
              t('constraintsSub'))),
          h('table', {
            style: {
              width: '100%',
              borderCollapse: 'collapse',
              border: '1px solid var(--dsw-alias-border-l1)',
              borderRadius: 10,
              overflow: 'hidden',
              background: 'var(--dsw-alias-bg-layer-1)',
              tableLayout: 'fixed',
            },
          },
          h('thead', null, h('tr', null,
            ...['ID', '', t('value'), 'g', t('phiD'), t('phiZ')].map((label, i) => h('th', {
              key: i,
              style: {
                ...cellStyle,
                textAlign: i > 1 ? 'right' : 'left',
                fontWeight: 600,
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              },
            }, label)))),
          h('tbody', null, ...constraints.map((c) => constraintRow(c, t)))))
        : null,

      // ---- orchestration history ----
      h('div', { style: { marginTop: 16 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 } },
          h('span', { style: { fontSize: 13, fontWeight: 650 } }, t('history')),
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            t('historySub')),
          h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            history.length + ' / ' + (snap?.audit?.records ?? 0))),
        history.length === 0
          ? h('div', {
            style: {
              border: '1px dashed var(--dsw-alias-border-l1)',
              borderRadius: 10,
              padding: '12px 14px',
              fontSize: 11,
              color: 'var(--dsw-alias-label-secondary)',
            },
          }, t('emptyHistory'))
          : h('table', {
            style: {
              width: '100%',
              borderCollapse: 'collapse',
              border: '1px solid var(--dsw-alias-border-l1)',
              borderRadius: 10,
              overflow: 'hidden',
              background: 'var(--dsw-alias-bg-layer-1)',
              tableLayout: 'fixed',
            },
          },
          h('thead', null, h('tr', null,
            ...[t('colTime'), t('colIter'), t('colAction'), t('colPatch'), t('colCheck')].map((label, i) => h('th', {
              key: i,
              style: {
                ...cellStyle,
                textAlign: i === 1 ? 'right' : 'left',
                fontWeight: 600,
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                width: i === 0 ? '9ch' : i === 1 ? '6ch' : i === 2 ? '11ch' : undefined,
              },
            }, label)))),
          h('tbody', null, ...history.slice().reverse().map((entry, index) => {
            const action = String(entry.action ?? '—')
            const tone = action === 'continue'
              ? 'var(--dsw-alias-state-success-primary)'
              : action === 'terminate'
                ? 'var(--dsw-alias-state-error-primary)'
                : 'var(--dsw-alias-state-warn-primary)'
            const time = typeof entry.at === 'string' ? entry.at.slice(11, 19) : '—'
            const patch = entry.patch
              ? entry.patch.production + ' · ' + (entry.patch.units ?? []).join(', ')
                + (entry.patch.cost ? '  (' + entry.patch.cost + ' L1)' : '')
              : t('noPatch')
            const check = entry.verification && entry.verification.length
              ? entry.verification[0]
              : t('clean')
            return h('tr', { key: (entry.seq ?? index) + '-' + time },
              h('td', { style: { ...cellStyle, fontVariantNumeric: 'tabular-nums' } }, time),
              h('td', { style: numeric }, String(entry.iteration ?? '—')),
              h('td', { style: { ...cellStyle, color: tone, fontWeight: 600 } }, action.toUpperCase()),
              h('td', {
                style: {
                  ...cellStyle,
                  color: entry.patch
                    ? 'var(--dsw-alias-label-primary)'
                    : 'var(--dsw-alias-label-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
                title: patch,
              }, patch),
              h('td', {
                style: {
                  ...cellStyle,
                  color: entry.verification && entry.verification.length
                    ? 'var(--dsw-alias-state-warn-primary)'
                    : 'var(--dsw-alias-label-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
                title: entry.reason || check,
              }, (entry.completed === true ? '✓ ' : entry.completed === false ? '… ' : '· ') + check))
          })))),

      snap?.error
        ? h('div', { style: { marginTop: 12, fontSize: 11, color: 'var(--dsw-alias-state-error-primary)' } }, snap.error)
        : null)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get('locale')
        if (locale) {
          try { locale.register(NS, 'en', EN) } catch { /* dictionary already owned */ }
          try { locale.register(NS, 'zh', ZH) } catch { /* dictionary already owned */ }
        }
        let translate = (key) => EN[key] ?? key
        if (locale) {
          try {
            const bound = locale.bind(NS)
            translate = (key) => {
              const value = bound(key)
              return value === key ? (EN[key] ?? key) : value
            }
          } catch { /* fall back to the built-in dictionary */ }
        }
        let activeLocale = 'en'
        if (locale) {
          try { activeLocale = locale.getLocale().active } catch { /* keep the default */ }
        }
        const View = (props) => h(Panel, { ...props, t: translate, localeActive: activeLocale })

        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: 'missile-mdo',
          order: 30,
          label: () => translate('view'),
        }, View))
      },
    }
  },
})
