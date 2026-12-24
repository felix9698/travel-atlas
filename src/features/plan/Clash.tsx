import type { Kind } from '../../../shared/index.ts'
import { open } from '../../app/state.ts'
import { Pill } from '../../ui/index.ts'
import { FileClock, GitCompareArrows } from 'lucide-react'
import type { Draft } from './data.ts'
import { t } from './i18n/index.ts'
import { Failure, mix, Say, stamp } from './kit.tsx'
import { comma, describe, diffLines, hiddenDiff } from './logic.ts'

/** 저장이 어긋났을 때. 다른 창에서 바뀐 곳을 보여 주고 둘 중 하나를 고르게 한다. 입력은 지우지 않는다. */
export function Clash<K extends Kind>({kind,of:{clash,aside,save,reopen}}:{kind:K,of:Draft<K>}) {
  if (aside) return <Say icon={<FileClock/>} title={t('clash.opened')} meta={t('clash.aside')}><Pill tone="fill" onClick={aside.restore}>{t('clash.putAgain')}</Pill><Pill tone="plain" onClick={aside.drop}>{t('common.discard')}</Pill></Say>
  if (!clash) return null
  const {error,current,mine} = clash
  if (error.code === 'COPY_CONFLICT') return <Say tone="warn" icon={<GitCompareArrows/>} title={t('clash.twoPcs')} meta={t('clash.twoPcsMeta')}><Pill tone="fill" onClick={()=>open({screen:'settings',params:{tab:'archive'}})}>{t('clash.choose')}</Pill></Say>
  if (!current) return <Failure error={error}/>
  const {onlyB} = diffLines(describe(kind,mine),describe(kind,current.data)), hidden = !onlyB.length && hiddenDiff(kind,mine,current.data)
  return <Say tone="warn" icon={<GitCompareArrows/>} title={t('save.elsewhere')} meta={mix(h=>t('clash.meta',{time:h[0],what:h[1]}),stamp(current.updatedAt),onlyB.map(l=>`${l.label} ${l.value}`).join(comma()) || hidden || t('clash.sameElse'))}>
    <Pill tone="fill" onClick={()=>void save(current)}>{t('clash.saveMine')}</Pill><Pill tone="plain" onClick={()=>void reopen()}>{t('clash.openTheirs')}</Pill></Say>
}
