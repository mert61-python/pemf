// Author: mertaygn, cglrgrkn
/** Klinik analizleri (2.4.5, Y839): alınmış her pakette hangi analizler açık. */
import { useTranslation } from 'react-i18next'
import { moduleStateText, nameOf } from '../../lib/adminText'
import AccessList from './AccessList'
import { ClinicPicker } from './shared'
import type { Panel } from './usePanel'

export default function PartsTab({ panel }: { panel: Panel }) {
  const { t } = useTranslation()
  const { clinic } = panel
  const { modules, parts } = panel.overview.catalog
  const texts = {
    all: t('admin.analiz.hepsiniAc'),
    none: t('admin.analiz.hicbiri'),
    stateAll: t('admin.analiz.hepsiAcik'),
    stateNone: t('admin.analiz.hicbiriAcik'),
    on: t('admin.analiz.acik'),
    off: t('admin.analiz.kapali'),
    missing: t('admin.durum.yok'),
  }
  /** Paket açık değilken seçim yalnız saklanır; «açık» denmez. */
  const waiting = { ...texts, stateAll: t('admin.analiz.hepsiSecili'), stateNone: t('admin.analiz.hicbiriSecili'), on: t('admin.analiz.secili'), off: t('admin.analiz.seciliDegil') }
  return (
    <div className="space-y-8">
      <ClinicPicker panel={panel} />
      {clinic && (
        <>
          <p className="max-w-3xl text-base text-muted">{t('admin.analiz.aciklama')}</p>
          <ul key={clinic.id} className="grid gap-6 lg:grid-cols-2">
            {clinic.modules.map((m) => {
              const items = parts.filter((p) => p.module === m.code).map((p) => ({ code: p.code, name: nameOf(parts, p.code), available: true }))
              if (!items.length) return null
              const name = nameOf(modules, m.code)
              return (
                <li key={m.code} className="card p-5" data-testid={`paket-${m.code}`}>
                  <h3>{name}</h3>
                  {m.state === 'none' ? (
                    <p className="mt-1 text-base text-muted">{t('admin.analiz.alinmamis')}</p>
                  ) : (
                    <>
                      <p className={`mb-3 mt-1 text-base ${m.state === 'open' ? 'text-muted' : 'text-danger'}`}>
                        {moduleStateText(m, false)}
                        {m.state !== 'open' && <span className="block text-muted">{t('admin.analiz.bekliyor')}</span>}
                      </p>
                      <AccessList
                        title={t('admin.kisi.analizleri')} owner={name} items={items} saved={m.parts} texts={m.state === 'open' ? texts : waiting} busy={panel.busy}
                        onSave={(list) => void panel.run('admin_set_clinic_parts', { p_clinic: clinic.id, p_module: m.code, p_parts: list }, `${clinic.name}, ${name}`)}
                      />
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
