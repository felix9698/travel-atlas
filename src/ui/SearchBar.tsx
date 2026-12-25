import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Glass } from './Glass.tsx'
import { useLayer } from './layer.ts'

/** 02 Specular Command의 닫힌 모습. 누르면 onOpen. */
export function SearchBar({label,hint,onOpen}:{label:string,hint?:string,onOpen:()=>void}) {
  return <Glass as="button" type="button" className="search" refract={{bezel:27}} onClick={onOpen} aria-label={label} aria-keyshortcuts="Control+K Meta+K">
    <span><Search aria-hidden/><em>{label}</em>{hint && <kbd>{hint}</kbd>}</span></Glass>
}

/** offer: 밖으로 묻는 줄. 처음부터 골라져 있지 않아 Enter만으로는 실행되지 않고, 화살표나 누르기로 직접 골라야 한다. */
export type CommandItem = {id:string,label:string,meta?:string,icon?:ReactNode,offer?:boolean}
export type CommandGroup = {label:string,items:CommandItem[]}
/** 열린 명령창. 거르기는 부르는 쪽이 한다. 한글 조합 중 Enter는 무시하고 Esc로 닫으면 열기 전 초점으로 돌아간다. */
export function Command({query,onQuery,groups,onPick,onClose,placeholder,empty}:{
  query:string,onQuery:(q:string)=>void,groups:CommandGroup[],onPick:(id:string)=>void,onClose:()=>void,placeholder:string,empty?:string
}) {
  const [active,setActive] = useState<string|null>(null)
  const root = useRef<HTMLDivElement>(null)
  useLayer(root,onClose,'input')
  const items = groups.flatMap(g=>g.items)
  // 결과가 늦게 와서 줄이 바뀌어도 고른 줄을 따라간다
  const held = items.findIndex(i=>i.id === active), at = held < 0 ? items.findIndex(i=>!i.offer) : held
  const shown = items[at]?.id
  useLayoutEffect(()=>{ root.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}) },[shown])
  return <div className="command-veil" ref={root} onPointerDown={e=>{ if (e.target === e.currentTarget) onClose() }}>
    <Glass className="command text" role="dialog" aria-modal aria-label={placeholder}>
      <label><Search aria-hidden/><input value={query} placeholder={placeholder} role="combobox" aria-expanded aria-controls="command-list"
        aria-activedescendant={items[at] && 'cmd-'+items[at].id} onChange={e=>{ setActive(null); onQuery(e.target.value) }}
        onKeyDown={e=>{
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (items.length) setActive(items[e.key === 'ArrowDown' ? (at+1)%items.length : (at < 1 ? items.length : at)-1].id)
          } else if (e.key === 'Enter' && items[at]) { e.preventDefault(); onPick(items[at].id) }
        }}/></label>
      <div id="command-list" role="listbox" data-scroll="command">
        {groups.filter(g=>g.items.length).map(g=><section key={g.label} role="group" aria-label={g.label}><h3>{g.label}</h3>
          {g.items.map(item=><div key={item.id} id={'cmd-'+item.id} role="option" aria-selected={items[at] === item}
            onPointerMove={()=>setActive(item.id)} onClick={()=>onPick(item.id)}>{item.icon}<span>{item.label}</span>{item.meta && <small>{item.meta}</small>}</div>)}
        </section>)}
        {!items.length && empty && <p>{empty}</p>}
      </div>
    </Glass>
  </div>
}
