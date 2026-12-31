// Author: mertaygn, cglrgrkn
/** Roller (2.4.5, Y839): izin × rol tablosu. Kutu, sunucu değişikliği yazıp yeniden okununca değişir. Dar ekranda her izin alt alta dört kutu olur. */
import { useTranslation } from 'react-i18next'
import { nameOf } from '../../lib/adminText'
import type { Panel } from './usePanel'

export default function RolesTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const { catalog, role_permissions } = panel.overview
  const { roles, permissions } = catalog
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
            return (
              <tr key={p.code} className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:py-3">
                <th scope="row" className="py-2 pr-4 max-md:col-span-2">{permission}</th>
                {roles.map((r) => {
                  const role = nameOf(roles, r.code)
                  const allowed = role_permissions[r.code].includes(p.code)
                  return (
                    <td key={r.code} className="md:text-center">
                      <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-3 md:justify-center">
                        <input
                          type="checkbox" className="size-5 shrink-0 accent-primary" checked={allowed} disabled={panel.busy}
                          onChange={() =>
                            void panel.run('admin_set_role_permission', { p_role: r.code, p_permission: p.code, p_allowed: !allowed }, `${role}, ${permission}`)
                          }
                        />
                        <span className="sr-only">{permission}: </span>
                        <span className="md:sr-only">{role}</span>
                      </label>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
