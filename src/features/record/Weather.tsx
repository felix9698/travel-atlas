import { CloudRain, CloudSun, Sun, Thermometer } from 'lucide-react'
import type { Entry } from '../../../shared/index.ts'
import { listed, t } from '../../app/i18n/index.ts'
import { formatNumber, getLocale } from '../../i18n/index.ts'

/** 기록에 붙인 그날의 날씨. 본문과 섞지 않고, 추정이라는 점과 출처·조회 시각을 함께 보인다. */
export function WeatherLine({weather}:{weather:NonNullable<Entry['weather']>}) {
  const {day,source,fetchedAt} = weather, wet = (day.rainMm ?? 0) >= 1
  const {minC,maxC} = day
  const heat = minC !== undefined && maxC !== undefined ? `${Math.round(minC)}~${Math.round(maxC)}°` : minC !== undefined ? t('weather.low',{temp:String(Math.round(minC))}) : maxC !== undefined ? t('weather.high',{temp:String(Math.round(maxC))}) : ''
  const text = listed(heat,day.rainMm !== undefined && (day.rainMm >= .1 ? t('weather.rain',{mm:formatNumber(day.rainMm,{minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:false})}) : t('weather.dry')))
  return <div className="r-weather">{wet ? <CloudRain/> : day.rainMm ? <CloudSun/> : day.rainMm === 0 ? <Sun/> : <Thermometer/>}<span><b>{text}</b><small>{t('weather.source',{source,date:new Date(fetchedAt).toLocaleDateString(getLocale())})}</small></span></div>
}
