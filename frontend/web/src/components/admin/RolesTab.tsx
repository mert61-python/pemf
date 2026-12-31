// Author: mertaygn, cglrgrkn
/**
 * Roller (2.4.5, Y839): izin × rol tablosu. Bütün klinikleri etkilediği için kutu önce sorar; sunucu değişikliği yazıp yeniden okununca değişir.
 * Dar ekranda her izin alt alta dört kutu olur.
 */
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { nameOf } from '../../lib/adminText'
import { ConfirmBox } from './shared'
import type { Panel } from './usePanel'

const boxId = (role: string, permission: string) => `rol-${role}-${permission}`

export default function RolesTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const { catalog, role_permissions } = panel.overview
  const { roles, permissions } = catalog
  /** Sorulan değişiklik; `allow` basıldığı andaki isteği taşır. */
  const [asking, setAsking] = useState<{ role: string; permission: string; allow: boolean } | null>(null)
  function close(role: string, permission: string) {
    setAsking(null)
    document.getElementById(boxId(role, permission))?.focus()
  }
  return (
    <div>
      <p className="max-w-3xl text-base text-muted">{t('admin.rol.aciklama')}</p>
      <table className="mt-6 w-full border-collapse text-left text-base max-md:block">
        <thead className="max-md:sr-only">
          <tr>
            <th scope="col" className="py-3 pr-4">{t('admin.rol.izin')}</th>
            {roles.map((r) => <th key={r.code} scope="col" className="px-2 py-3 text-center">{nameOf(roles, r.code)}</th>)}
          </tr>
        </thead>
        <tbody className="border-b border-border max-md:block">
          {permissions.map((p) => {
            const permission = nameOf(permissions, p.code)
            const ask = asking?.permission === p.code ? asking : null
            const askedRole = ask && nameOf(roles, ask.role)
            return (
              <Fragment key={p.code}>
                <tr className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:py-3">
                  <th scope="row" className="py-2 pr-4 max-md:col-span-2">{permission}</th>
                  {roles.map((r) => {
                    const allowed = role_permissions[r.code].includes(p.code)
                    return (
                      <td key={r.code} className="md:text-center">
                        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-3 md:justify-center">
                          <input
                            id={boxId(r.code, p.code)} type="checkbox" className="size-5 shrink-0 accent-primary" checked={allowed} disabled={panel.busy}
                            onChange={() => { panel.setNotice(null); setAsking({ role: r.code, permission: p.code, allow: !allowed }) }}
                          />
                          <span className="sr-only">{permission}: </span>
                          <span className="md:sr-only">{nameOf(roles, r.code)}</span>
                        </label>
                      </td>
                    )
                  })}
                </tr>
                {ask && (
                  <tr className="max-md:block">
                    <td colSpan={roles.length + 1} className="pb-4 max-md:block">
                      <ConfirmBox
                        key={ask.role} busy={panel.busy} danger={!ask.allow} label={ask.allow ? t('admin.rol.ver') : t('admin.rol.kaldir')}
                        question={ask.allow ? t('admin.rol.verSorusu', { rol: askedRole, izin: permission }) : t('admin.rol.kaldirSorusu', { rol: askedRole, izin: permission })}
                        onCancel={() => close(ask.role, p.code)}
                        onConfirm={() => {
                          close(ask.role, p.code)
                          void panel.run('admin_set_role_permission', { p_role: ask.role, p_permission: p.code, p_allowed: ask.allow }, `${askedRole}, ${permission}`)
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
