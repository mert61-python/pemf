// Author: mertaygn, cglrgrkn
/**
 * Kullanıcılar (2.4.5, Y839): kliniğin çalışanları; kişi başına modül ve analiz (verilmiş · klinikte var ama verilmemiş · klinikte yok),
 * rol, kişiye özel izin, klinikten çıkarma ve çağrılar.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Clinic, Member, Team } from '../../lib/adminApi'
import { dayText, exceptionsText, nameOf } from '../../lib/adminText'
import AccessList from './AccessList'
import { ClinicPicker, ConfirmButton, Field, For } from './shared'
import { useServerDraft, type Panel } from './usePanel'

type Props = { panel: Panel; clinic: Clinic; team: Team }

function RoleSelect({ id, panel, value, onChange }: { id: string; panel: Panel; value: string; onChange: (v: string) => void }) {
  const { roles } = panel.overview.catalog
  return (
    <select id={id} className="input min-h-11" value={value} onChange={(e) => onChange(e.target.value)}>
      {roles.map((r) => <option key={r.code} value={r.code}>{nameOf(roles, r.code)}</option>)}
    </select>
  )
}

function Invites({ panel, clinic, team }: Props) {
  const { t } = useTranslation()
  const { roles } = panel.overview.catalog
  const [email, setEmail] = useState('')
  const [role, setRole] = useState(roles[0].code)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (await panel.run('admin_team_invite', { p_clinic: clinic.id, p_email: email.trim(), p_role: role }, email.trim())) setEmail('')
  }
  return (
    <section className="card max-w-3xl p-5">
      <form onSubmit={submit} className="space-y-4" data-testid="kisi-cagir">
        <h2 className="text-2xl">{t('admin.cagri.baslik')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('admin.cagri.eposta')}>
            {(id) => <input id={id} type="email" className="input min-h-11" value={email} required autoComplete="off" onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field label={t('admin.kisi.rolu')}>{(id) => <RoleSelect id={id} panel={panel} value={role} onChange={setRole} />}</Field>
        </div>
        <p className="text-base text-muted">{t('admin.cagri.aciklama')}</p>
        <button type="submit" disabled={panel.busy} className="btn-primary disabled:opacity-60">{t('admin.cagri.gonder')}</button>
      </form>
      {team.invites.length > 0 && (
        <>
          <h3 className="mt-6">{t('admin.cagri.bekleyen')}</h3>
          <ul className="mt-2 border-b border-border">
            {team.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3">
                <span className="min-w-0 break-words text-base">
                  {t('admin.cagri.satir', { eposta: i.email, rol: nameOf(roles, i.role), tarih: dayText(i.expires) })}
                  {i.invited_by && <span className="block text-muted">{t('admin.cagri.cagiran', { kisi: i.invited_by })}</span>}
                </span>
                <button
                  type="button" disabled={panel.busy} className="btn-ghost dugme-kisa disabled:opacity-60"
                  onClick={() => void panel.run('admin_team_invite_cancel', { p_clinic: clinic.id, p_invite: i.id }, i.email)}
                >
                  {t('admin.cagri.geriAl')}<For name={i.email} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Permissions({ panel, member, who }: { panel: Panel; member: Member; who: string }) {
  const { t } = useTranslation()
  const { permissions } = panel.overview.catalog
  return (
    <div>
      <h4 className="font-baslik text-xl font-bold">{t('admin.kisi.izinleri')}<For name={who} /></h4>
      <ul className="mt-2 border-t border-border">
        {permissions.map((p) => {
          const own = p.code in member.exceptions
          const allowed = own ? member.exceptions[p.code] : panel.overview.role_permissions[member.role].includes(p.code)
          const name = nameOf(permissions, p.code)
          const what = `${who}, ${name}`
          const durum = allowed ? t('admin.analiz.acik') : t('admin.analiz.kapali')
          const set = (value: boolean | null) =>
            void panel.run('admin_set_user_permission', { p_user: member.user_id, p_permission: p.code, p_allowed: value }, what)
          return (
            <li key={p.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-2" data-testid={`izin-${p.code}`}>
              <span className="min-w-0 text-base">
                {name}
                <span className={`block ${allowed ? 'text-success' : 'text-danger'}`}>{own ? t('admin.kisi.izinOzel', { durum }) : t('admin.kisi.izinRolden', { durum })}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                {own && (
                  <button type="button" disabled={panel.busy} onClick={() => set(null)} className="btn-ghost dugme-kisa disabled:opacity-60">
                    {t('admin.kisi.izinRoluneDon')}<For name={what} />
                  </button>
                )}
                <button type="button" disabled={panel.busy} onClick={() => set(!allowed)} className="btn-ghost dugme-kisa disabled:opacity-60">
                  {allowed ? t('admin.kisi.izinKapat') : t('admin.kisi.izinAc')}<For name={what} />
                </button>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function MemberCard({ panel, clinic, team, member }: Props & { member: Member }) {
  const { t } = useTranslation()
  const { modules, parts, roles, permissions } = panel.overview.catalog
  const [role, setRole] = useServerDraft(member.role)
  const who = member.name || member.email
  const texts = {
    all: t('admin.kisi.tamaminaDon'),
    none: t('admin.kisi.hicbiriniVerme'),
    stateAll: t('admin.kisi.tamami'),
    stateNone: t('admin.kisi.hicbiri'),
    on: t('admin.kisi.verilmis'),
    off: t('admin.kisi.verilmemis'),
    missing: t('admin.kisi.klinikteYok'),
  }
  const moduleItems = modules
    .filter((m) => !m.open_to_all)
    .map((m) => ({ code: m.code, name: nameOf(modules, m.code), available: team.modules.some((x) => x.code === m.code && x.state === 'open') }))
  const partItems = parts.map((p) => ({ code: p.code, name: nameOf(parts, p.code), group: nameOf(modules, p.module), available: team.parts.includes(p.code) }))
  const given = moduleItems.filter((m) => m.available && member.modules?.includes(m.code)).length
  const ozet = member.modules === null ? texts.stateAll : given ? String(given) : texts.stateNone
  const ozel = exceptionsText(member.exceptions, permissions)
  const cikarSorusu = t('admin.kisi.cikarSorusu', { kisi: who }) + (ozel && ` ${t('admin.kisi.cikarOzelIzin', { izinler: ozel })}`)
  const person = { p_clinic: clinic.id, p_user: member.user_id }
  return (
    <details className="group border-t border-border" data-testid={`kisi-${member.user_id}`}>
      <summary className="flex items-center justify-between gap-4 py-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block break-words text-lg font-bold">{who}</span>
          {member.name && <span className="block break-words text-base text-muted">{member.email}</span>}
          <span className="block text-base text-muted">{nameOf(roles, member.role)} · {t('admin.kisi.modulOzeti', { ozet })}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-2xl leading-none text-primary transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="grid gap-x-12 gap-y-8 pb-8 lg:grid-cols-2">
        <div className="space-y-8">
          <AccessList
            title={t('admin.kisi.modulleri')} owner={who} items={moduleItems} saved={member.modules} texts={texts} busy={panel.busy}
            onSave={(list) => void panel.run('admin_team_set_modules', { ...person, p_modules: list }, `${who}, ${t('admin.kisi.modulleri')}`)}
          />
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('admin.kisi.rolu')}>{(id) => <RoleSelect id={id} panel={panel} value={role} onChange={setRole} />}</Field>
            <button
              type="button" disabled={panel.busy || role === member.role} className="btn-primary dugme-kisa disabled:opacity-60"
              onClick={() => void panel.run('admin_team_set_role', { ...person, p_role: role }, `${who}, ${nameOf(roles, role)}`)}
            >
              {t('admin.kisi.roluKaydet')}<For name={who} />
            </button>
          </div>
          <Permissions panel={panel} member={member} who={who} />
        </div>
        <div className="space-y-8">
          <AccessList
            title={t('admin.kisi.analizleri')} owner={who} items={partItems} saved={member.parts} texts={texts} busy={panel.busy}
            onSave={(list) => void panel.run('admin_team_set_parts', { ...person, p_parts: list }, `${who}, ${t('admin.kisi.analizleri')}`)}
          />
          <ConfirmButton
            panel={panel} label={t('admin.kisi.cikar')} name={who} question={cikarSorusu}
            onConfirm={() => void panel.run('admin_team_remove', person, who)}
          />
        </div>
      </div>
    </details>
  )
}

export default function UsersTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const { clinic, team, teamError } = panel
  return (
    <div className="space-y-8">
      <ClinicPicker panel={panel} />
      {teamError && <p role="alert" className="text-danger">{teamError}</p>}
      {clinic && !team && !teamError && <p role="status" className="text-muted">{t('admin.okunuyor')}</p>}
      {clinic && team && (
        <div key={clinic.id} className="space-y-8">
          <section>
            <p className="mb-4 max-w-3xl text-base text-muted">{t('admin.kisi.aciklama')}</p>
            {team.members.length === 0 ? (
              <p className="text-muted">{t('admin.kisi.yok')}</p>
            ) : (
              <div className="border-b border-border">
                {team.members.map((m) => <MemberCard key={m.user_id} panel={panel} clinic={clinic} team={team} member={m} />)}
              </div>
            )}
          </section>
          <Invites panel={panel} clinic={clinic} team={team} />
        </div>
      )}
    </div>
  )
}
