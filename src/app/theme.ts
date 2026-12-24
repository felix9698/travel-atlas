import type { MapTokens } from '../map/index.ts'

export type Theme = 'dark'|'light'
/** 시간은 색이다. 가장 이른 해 → 가장 최근 해. 핀·방문 면·이동선·시간 눈금이 함께 쓴다. */
const RAMP:Record<Theme,string[]> = {
  light:['#6449da','#8543d3','#a23ec5','#bc3ab1','#d23898','#e3397b','#f0415a','#f8502c','#ed6e02','#df8711','#d49811'],
  dark:['#968dfe','#b586fb','#d082ee','#e77fdb','#fb7ec5','#fd8bac','#ff969a','#fda28d','#feab7e','#ffb469','#ffbe3f']
}
const channel = (hex:string,i:number) => parseInt(hex.slice(1+i*2,3+i*2),16)
/** t: 0(가장 이른 해) ~ 1(가장 최근 해) */
export function rampAt(theme:Theme,t:number) {
  const ramp = RAMP[theme], at = Math.max(0,Math.min(1,t))*(ramp.length-1), i = Math.min(ramp.length-2,Math.floor(at))
  return '#'+[0,1,2].map(c=>Math.round(channel(ramp[i],c)+(channel(ramp[i+1],c)-channel(ramp[i],c))*(at-i)).toString(16).padStart(2,'0')).join('')
}
export function yearColors(theme:Theme,first:number,last:number) {
  return Array.from({length:last-first+1},(_,i)=>rampAt(theme,last === first ? 1 : i/(last-first)))
}

// 색은 연도에만 쓴다. 날짜를 모르는 곳(visited)과 묶음(pin)은 무채색에 가깝게 둔다.
// 평면에서는 바다를 비워 지도 상자의 배경(--sea)이 끝까지 이어지게 한다(지도는 세계 밖을 칠하지 않아 색이 끊긴다).
// 지구본에서는 구가 떠 보이도록 옅게 칠한다. 나머지는 해석된 색 문자열이다.
const globe:Record<Theme,MapTokens> = {
  dark:{
    sea:'rgba(52,66,168,.42)',background:'var(--sea)',land:'#1d1742',border:'#3d3575',coast:'#8fa6ff',coastGlow:'#6d86ff',
    shoals:['#1a2768','#213480','#2a4499','#3659b6'],graticule:'rgba(160,180,255,.36)',
    visited:'#b9bfeb',visitedOpacity:.24,visitedLabel:'#ffffff',label:'#a5a8dc',halo:'rgba(20,14,52,.92)',focus:'#ffd98a',
    pin:'#cfd4ff',planned:'#6fe3d2',wish:'#ff9ecb',transit:'#b9bfeb',route:'#ffd98a',
    water:'#20418f',park:'#1c3353',road:'#3e3880',arterial:'#8a5f9c',roadCasing:'#120e30',rail:'#5a5496',building:'#4a4288',
    cityLand:'#1a153e',cityLabel:'#d5d7fb'
  },
  light:{
    sea:'rgba(214,246,246,.42)',background:'var(--sea)',land:'#fdfdfa',border:'#c3d3d6',coast:'#2f7f97',
    shoals:['#97d5df','#abe0e4','#c3ebea','#def6f1'],graticule:'rgba(12,84,112,.38)',
    visited:'#5d7c8c',visitedOpacity:.26,visitedLabel:'#0d2b3c',label:'#38596a',halo:'rgba(255,255,255,.9)',focus:'#0b56d6',
    pin:'#33566a',planned:'#00786c',wish:'#c2347c',transit:'#33566a',route:'#0b56d6',
    water:'#9bd8e0',park:'#b9e6c6',road:'#ffffff',arterial:'#ffc79a',roadCasing:'#bfd3d8',rail:'#a9bcc2',building:'#bcd3da',
    cityLand:'#eef3f1',cityLabel:'#2b4a5a'
  }
}
const flat:Record<Theme,MapTokens> = {dark:{...globe.dark,sea:'rgba(0,0,0,0)'},light:{...globe.light,sea:'rgba(0,0,0,0)'}}
export const mapTokens = {mercator:flat,globe}
