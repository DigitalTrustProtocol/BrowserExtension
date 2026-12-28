import { describe, expect, it } from 'vitest'
import { CONTENT_EN } from './fallback-en'
import { t, resetContentI18nForTests } from './index'
import en from '../../../public/locales/en.json'
import da from '../../../public/locales/da.json'
import de from '../../../public/locales/de.json'
import es from '../../../public/locales/es.json'
import fr from '../../../public/locales/fr.json'
import itLocale from '../../../public/locales/it.json'
import pt from '../../../public/locales/pt.json'

const catalogs: Record<string, Record<string, string>> = {
  da,
  de,
  es,
  fr,
  it: itLocale,
  pt,
}

describe('locale catalogs', () => {
  const placeholders = (text: string) =>
    [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort()

  it.each(Object.keys(catalogs))('%s has the same keys as English', (lang) => {
    expect(Object.keys(catalogs[lang]).sort()).toEqual(Object.keys(en).sort())
  })

  it.each(Object.keys(catalogs))('%s keeps every placeholder', (lang) => {
    const wrong = Object.entries(en).filter(
      ([key, text]) =>
        placeholders(catalogs[lang][key]).join() !== placeholders(text).join(),
    )
    expect(wrong.map(([key]) => key)).toEqual([])
  })

  it.each(Object.keys(catalogs))('%s has no wrongly decoded text', (lang) => {
    // UTF-8 read as cp1252 ("Ã¸", "â€¦") or lost characters (U+FFFD).
    const garbled = /[ÃÂ][\u0080-\u00bf\u2013-\u2122]|â[\u0080-\u009f€„†‡]|\ufffd/
    const wrong = Object.entries(catalogs[lang]).filter(([, text]) =>
      garbled.test(text),
    )
    expect(wrong.map(([key]) => key)).toEqual([])
  })
})

describe('content locale catalog', () => {
  it('keeps embedded English aligned with public/locales/en.json content.*', () => {
    const jsonKeys = Object.keys(en)
      .filter((key) => key.startsWith('content.'))
      .sort()
    expect(Object.keys(CONTENT_EN).sort()).toEqual(jsonKeys)
    for (const key of jsonKeys) {
      expect(en[key as keyof typeof en]).toBe(CONTENT_EN[key])
    }
  })

  it('interpolates with single braces from embedded English', () => {
    resetContentI18nForTests()
    expect(t('content.card.scoreTotal', { count: 2 })).toBe('Total 2')
  })
})

describe('X-id data-layer copy', () => {
  const keys = [
    'panel.subjectHeader.unknownUser',
    'panel.subjectHeader.notIdentifiedYet',
    'panel.subjectHeader.profileNotIdentified',
    'panel.subjectHeader.externalTrusted',
    'panel.notes.outgoingUnavailable',
    'graph.filterFinalStatements',
    'graph.filterFinalStatementsHint',
    'graph.all',
    'graph.refresh',
    'graph.staleHint',
    'application.refresh',
    'application.staleHint',
  ] as const

  it('keeps unidentified and outgoing-unavailable keys in every locale', () => {
    for (const catalog of [en, da, de, es, fr, itLocale, pt]) {
      for (const key of keys) {
        expect(catalog[key].trim().length).toBeGreaterThan(0)
      }
    }
  })
})

describe('JustWorks copy', () => {
  const keys = [
    'justWorks.settingUp',
    'justWorks.settingUpHint',
    'justWorks.readyTitle',
    'start.hint',
    'start.linked',
    'start.create',
    'start.haveKey',
    'wizard.modeQuestion',
    'wizard.modeHint',
    'wizard.modeLiveDesc',
    'wizard.modeDemoDesc',
    'justWorks.seeding',
    'panel.demoMode',
    'panel.mode',
    'panel.modeLive',
    'panel.modeDemo',
    'panel.modeAria',
    'panel.modeHintLive',
    'panel.modeHintDemo',
    'panel.modeTitleLive',
    'panel.modeTitleDemo',
    'panel.demoBanner',
    'panel.demoTrustData',
    'panel.liveTrustData',
    'panel.demoEvents',
    'panel.trustStatements',
    'panel.xIdentities',
    'panel.switchingDemo',
    'panel.switchingLive',
    'panel.demoOnSeeded',
    'panel.demoOn',
    'panel.liveOn',
    'panel.modeSwitchFailed',
    'panel.seedingHint',
    'panel.loadingDemoData',
    'panel.loadingLiveData',
    'home.unsupportedSite',
    'home.unsupportedSiteHint',
    'home.openX',
    'home.xLoggedOut',
    'home.xLoggedOutHint',
    'account.completeSetup',
    'account.completeSetupHint',
    'account.statusBackup',
    'account.backupDone',
    'account.backupMissing',
    'account.markBackedUp',
    'account.openNostrKeys',
    'account.bindingMissingBackup',
    'account.bindingSetupIntro',
    'account.setupStepsAria',
    'account.stepRecoveryHelp',
    'account.stepBioHelp',
    'account.statusKeyBinding',
    'account.stepBindingHelp',
    'account.stepDone',
    'account.bindingDetail',
  ] as const

  it('keeps JustWorks keys in every locale', () => {
    for (const catalog of [en, da, de, es, fr, itLocale, pt]) {
      for (const key of keys) {
        expect(catalog[key].trim().length).toBeGreaterThan(0)
      }
    }
  })
})
