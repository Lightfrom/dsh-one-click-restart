/**
 * Client half of the one-click restart plugin.
 *
 * It registers one text button in the sidebar-foot action seat — the seat
 * beside Settings, unoccupied in the shipped composition — and drives the whole
 * restart from the page, because the page is the only thing that survives a
 * restart and can tell the user when the new instance is up:
 *
 *   click → POST the Host endpoint → show "重启中" → poll the same endpoint
 *   until the replacement answers → reload the page.
 *
 * Styling follows the sidebar's own scale through theme tokens only: the same
 * 14px label size, `--dsw-radius-md` geometry and `--dsw-alias-*` colors the
 * neighbouring controls use, so the button inherits every theme, light or dark.
 */
window.__ModuleLoader__.load({
  id: 'dsh-one-click-restart',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Dictionary namespace owned by this plugin. */
    const NS = 'restart-button'
    /** Host route prefix owned by this plugin's Host half. */
    const PREFIX = '/__local-restart'
    const RESTART_URL = `${PREFIX}/restart`
    const PING_URL = `${PREFIX}/ping`

    /** Simplified Chinese dictionary (the key-set source of truth). */
    const zh = {
      action: '重启',
      restarting: '重启中',
      failed: '重启失败',
      title: '重启 Harness',
      description: '关闭并重新启动本应用；页面会在新的实例就绪后自动刷新。',
    }
    /** English dictionary, checked complete against the zh key set. */
    const en = {
      action: 'Restart',
      restarting: 'Restarting',
      failed: 'Restart failed',
      title: 'Restart Harness',
      description: 'Quits and relaunches the application; this page reloads once the new instance is up.',
    }

    /** Style-tag identity, so a second activation reuses one tag instead of stacking sheets. */
    const STYLE_ID = 'dsh-one-click-restart/restart-button.css'

    const styles = `
.rbk-chip {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  width: 100%;
  min-width: 0;
  height: 36px;
  margin: 0;
  padding: 0 10px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-family: var(--dsw-font-family);
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
  transition: background .15s var(--ds-ease-in-out, ease);
}
.rbk-chip:hover { background: var(--dsw-alias-interactive-bg-hover); }
.rbk-chip:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.rbk-chip:disabled { cursor: progress; }
.rbk-icon { flex: none; display: inline-flex; }
.rbk-label {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.rbk-chip[data-rail="true"] {
  width: 36px;
  height: 36px;
  padding: 0;
  justify-content: center;
}
.rbk-chip[data-rail="true"] .rbk-label { display: none; }
.rbk-chip[data-state="failed"] { color: var(--dsw-alias-state-error-primary); }
.rbk-spin { animation: rbk-spin 1s linear infinite; }
@keyframes rbk-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .rbk-spin { animation: none; }
  .rbk-chip { transition: none; }
}
`

    /**
     * Install this button's stylesheet once, the way every shipped client
     * plugin does: one tagged `<style>` in the document head, removed again
     * when the plugin is disposed.
     * @returns the disposer removing the tag this call owns.
     */
    const insertStyles = () => {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css=${JSON.stringify(STYLE_ID)}]`)
      if (existing !== null) return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-one-click-restart'
      tag.dataset.pluginCss = STYLE_ID
      tag.textContent = styles
      document.head.appendChild(tag)
      return () => {
        tag.remove()
      }
    }

    /** The refresh glyph, drawn inline so the plugin needs no component package. */
    const RefreshIcon = ({ spinning }) => h('svg', {
      className: spinning ? 'rbk-icon rbk-spin' : 'rbk-icon',
      width: 16,
      height: 16,
      viewBox: '0 0 16 16',
      'aria-hidden': 'true',
      focusable: 'false',
      children: h('path', {
        d: 'M13.5 8a5.5 5.5 0 1 1-1.7-3.97M13.5 2.4V6h-3.6',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
    })

    /**
     * One button's whole state, outside React: the click hands the work to the
     * Host, and every button instance has to show the same phase.
     */
    const store = {
      phase: 'idle',
      listeners: new Set(),
      subscribe(listener) {
        store.listeners.add(listener)
        return () => {
          store.listeners.delete(listener)
        }
      },
      snapshot() {
        return store.phase
      },
      set(phase) {
        if (store.phase === phase) return
        store.phase = phase
        for (const listener of store.listeners) listener()
      },
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

    /** Whether the Harness is answering again on this origin. */
    const alive = async () => {
      try {
        const response = await fetch(`${PING_URL}?t=${String(Date.now())}`, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        })
        return response.ok
      } catch {
        return false
      }
    }

    /**
     * Ask the Host to restart, then wait for the replacement and reload.
     *
     * A fetch that never answers is the expected shape of success here: the
     * process that would have replied is the one being replaced. A response
     * that does arrive with a non-2xx status is the other case: the Host
     * refused or could not schedule the restart, so waiting for it to come
     * back would only hide the cause for three minutes.
     */
    const restart = async () => {
      if (store.phase === 'restarting') return
      store.set('restarting')
      try {
        const response = await fetch(RESTART_URL, {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        })
        if (!response.ok) {
          store.set('failed')
          return
        }
      } catch {
        // Expected: the restart removes the process that owns this connection.
      }
      const askedAt = Date.now()
      const deadline = askedAt + 180_000
      let downSeen = false
      while (Date.now() < deadline) {
        const up = await alive()
        if (!up) downSeen = true
        // An answer that cannot be the old instance (it is already gone) is the
        // replacement coming up; then the page reloads onto the new process.
        else if (downSeen && Date.now() - askedAt > 1_500) {
          window.location.reload()
          return
        }
        await sleep(700)
      }
      store.set('failed')
    }

    /** The sidebar-foot action: one text button, one click, no confirmation. */
    function RestartAction({ wide, t }) {
      const phase = React.useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
      const restarting = phase === 'restarting'
      const label = restarting ? t('restarting') : phase === 'failed' ? t('failed') : t('action')
      const rail = wide === false
      return h('button', {
        type: 'button',
        className: 'rbk-chip',
        'data-rail': rail ? 'true' : 'false',
        'data-state': phase,
        'aria-label': t('title'),
        title: t('description'),
        disabled: restarting,
        onClick: () => {
          void restart()
        },
      }, h(RefreshIcon, { spinning: restarting }), h('span', { className: 'rbk-label' }, label))
    }

    return {
      inject: ['slots', 'locale'],
      /**
       * Register the button, unless the row is switched off.
       *
       * The switch is the row's `enabled` config, so turning the plugin off in
       * the Plugins page takes the button with it — the sidebar then holds
       * nothing of this plugin, which is what keeps a restart feature the
       * Harness ships later from ever meeting a second one here.
       * @param ctx - Client root context.
       * @param config - validated row config, shared with this row's Host half.
       */
      apply(ctx, config) {
        if (config?.enabled === false) return
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'restart-button: dictionaries')
        ctx.effect(insertStyles, 'restart-button: styles')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'restart-harness',
          order: 0,
          locale: NS,
        }, (props) => h(RestartAction, { ...props, t })))
      },
    }
  },
})
