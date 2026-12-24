import type { Language } from '../../shared/model.ts'
import { resources } from './language.ts'

export const mapText = {
  title:'여행 지도',
  staticTitle:'여행 지도 · 정적 세계지도',
  keys:'대괄호 키로 이전 또는 다음 장소, Enter로 선택, Shift+Enter로 묶음 목록, Esc로 해제',
  empty:'현재 화면에 장소가 없습니다.',
  unnamed:'이름 없는 장소',
  cluster:(count:number)=>'장소 '+count+'개 묶음',
  localError:'세계 지도 자료를 불러오지 못했습니다. 지도를 다시 열어 주세요.',
  symbolError:'지도 이름과 핀을 그리지 못했습니다.',
  mapError:'지도 일부를 표시하지 못했습니다.',
  detailError:'상세 지도에 연결하지 못했습니다.',
  noWebGL:'정적 지도 · WebGL을 사용할 수 없어 상세 지도와 지구본을 표시할 수 없습니다.'
}

export type MapMessages = Readonly<typeof mapText>

export function mapMessages(language?:Language):MapMessages {
  return resources(language)?.messages ?? mapText
}
