import { useMemo } from 'react'
import { timelineOf } from './model.ts'
import { themeOf, useApp } from './state.ts'
import { yearColors } from './theme.ts'

/** 연도 색. 핀·눈금·달력·목록이 같은 색을 쓴다. */
export function useYearColors() {
  const theme = useApp(themeOf), time = useApp(timelineOf)
  return useMemo(()=>{
    const colors = yearColors(theme,time.first,time.last)
    return {time,colors,colorOf:(year?:number)=>year ? colors[year-time.first] : undefined}
  },[theme,time])
}
