import { useId, type CSSProperties } from 'react'
import { dateKey } from '../../app/derive.ts'
import { getLanguage, getLocale } from '../../i18n/index.ts'
import { t } from './i18n/index.ts'
import { lookOf, type Mark } from './logic.ts'

// 100×100 안의 여섯 테두리. 안쪽 줄은 같은 모양을 줄여 쓴다.
const wavy = (n:number,r:number,d:number) => 'M'+Array.from({length:n*2},(_,i)=>{ const a = i*Math.PI/n, k = r+(i%2 ? -d : d); return `${(50+k*Math.sin(a)).toFixed(1)} ${(50-k*Math.cos(a)).toFixed(1)}` }).join('L')+'Z'
const poly = (n:number,r:number) => 'M'+Array.from({length:n},(_,i)=>{ const a = (i+.5)*2*Math.PI/n; return `${(50+r*Math.sin(a)).toFixed(1)} ${(50-r*Math.cos(a)).toFixed(1)}` }).join('L')+'Z'
const shapes = ['M50 5a45 45 0 1 1-.01 0Z','M14 17h72q7 0 7 7v52q0 7-7 7H14q-7 0-7-7V24q0-7 7-7Z',poly(8,48),'M50 14c27 0 46 16 46 36S77 86 50 86 4 70 4 50 23 14 50 14Z',wavy(22,44,2.2),poly(6,49)]
/** 스탬프 안 작은 그림: 물결, 산, 해, 별, 비행기, 나침반 */
const motifs = ['M35 28q4-4 7.5 0t7.5 0 7.5 0 7.5 0M35 33q4-4 7.5 0t7.5 0 7.5 0 7.5 0','M34 34l10-13 6 8 5-6 11 11','M42 32a8 8 0 0 1 16 0M37 32h26M50 18v3M39 22l2 2.4M61 22l-2 2.4','M50 18l2.8 6 6.4.7-4.8 4.3 1.4 6.4-5.8-3.3-5.8 3.3 1.4-6.4-4.8-4.3 6.4-.7Z','M36 30l28-9-9 13-5-3-4 4v-6Z','M50 17v18M41 26h18M50 20l4 6-4 6-4-6Z']

/** 도장 안의 이름. 한국어는 글자 수로, 다른 언어는 폭으로 크기를 정하고 길면 두 줄로 나눈다. */
function fit(name:string) {
  if (getLanguage() === 'ko') return {lines:[name],size:name.length > 6 ? 11 : name.length > 4 ? 13.5 : name.length > 2 ? 17 : 21}
  const wide = (s:string) => [...s].reduce((n,c)=>n+(c > '\u2e80' ? 1 : .56),0), sized = (lines:string[],most:number) => ({lines,size:Math.min(most,62/Math.max(...lines.map(wide)))})
  const one = sized([name],20), words = name.split(' ')
  if (one.size >= 10 || words.length < 2) return one
  const two = words.slice(1).map((_,i)=>sized([words.slice(0,i+1).join(' '),words.slice(i+1).join(' ')],10.5)).sort((a,b)=>b.size-a.size)[0]
  return two.size > one.size ? two : one
}
const digits = (key:string) => new Intl.DateTimeFormat(getLocale(),{timeZone:'UTC',year:'numeric',...(key.length > 4 && {month:'2-digit'}),...(key.length > 7 && {day:'2-digit'})}).format(new Date(key))
/** 나라 하나의 스탬프. 모양, 기울기, 번짐은 지역 코드가 정하고 색은 첫 방문의 해가 정한다. */
export function Stamp({mark,name,english,color}:{mark:Mark,name:string,english?:string,color?:string}) {
  const id = useId(), {shape,tilt,motif,ink,ticks} = lookOf(mark.region), key = dateKey(mark.date), {lines,size} = fit(name), date = !key ? t('stamp.noDate') : getLanguage() === 'ko' ? key.replaceAll('-','. ')+(key.length < 10 ? '' : '.') : digits(key), latin = (english === name ? mark.region : english ?? mark.region).toUpperCase().slice(0,22)
  return <svg className="ps-ink" viewBox="0 0 100 100" aria-hidden style={{'--y':color,rotate:tilt+'deg',filter:`url(#ink${ink})`} as CSSProperties}>
    <path d={shapes[shape]} strokeWidth={3}/><path d={shapes[shape]} strokeWidth={.9} transform="translate(50 50) scale(.9) translate(-50 -50)"/>
    {(shape === 0 || shape === 4) && <circle cx={50} cy={50} r={33.5} strokeWidth={2.4} strokeDasharray={`.7 ${2*Math.PI*33.5/ticks-.7}`} opacity={.6}/>}
    <path d={motifs[motif]} strokeWidth={1.5}/>
    {lines.map((line,i)=><text key={i} x={50} y={lines.length > 1 ? 46+i*10.2 : 54} fontSize={size}>{line}</text>)}<path d="M26 59.5h48" strokeWidth={.9}/><text className="d" x={50} y={68} fontSize={8.6}>{date}</text>
    <path id={id} d="M24 74q26 9 52 0" stroke="none"/><text className="e" fontSize={latin.length > 13 ? 4.6 : 5.8}><textPath href={'#'+id} startOffset="50%">{latin}</textPath></text>
  </svg>
}
/** 잉크 번짐 네 가지. 한 번만 정의하고 모든 스탬프가 나눠 쓴다. */
export const Inks = () => <svg width={0} height={0} style={{position:'absolute'}} aria-hidden>{[3,11,27,42].map((seed,i)=><filter key={seed} id={'ink'+i} x="-5%" y="-5%" width="110%" height="110%">
  <feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves={2} seed={seed} result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale={1.8} result="d"/>
  <feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves={3} seed={seed+5}/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.4 2.75" result="m"/><feComposite in="d" in2="m" operator="in"/></filter>)}</svg>
