import type { Translation } from '../language.ts'

export default {
  messages:{
    title:'旅の地図',
    staticTitle:'旅の地図 · 静止画の世界地図',
    keys:'角括弧キーで前後の場所に移動し、Enterで選択します。Shift+Enterでグループ内の場所を一覧表示し、Escでフォーカスを解除します。',
    empty:'表示範囲内に場所がありません。',
    unnamed:'名前のない場所',
    cluster:count=>count+'件の場所をまとめたグループ',
    localError:'世界地図を読み込めませんでした。地図を開き直してください。',
    symbolError:'地名とピンを描画できませんでした。',
    mapError:'地図の一部を表示できませんでした。',
    detailError:'詳細地図のサービスに接続できませんでした。',
    noWebGL:'静止画の地図 · WebGLが使えないため、詳細地図と地球儀は表示できません。'
  },
  shortNames:{TW:'台湾'},
  unassigned:'未指定',
  attribution:'地図の出典の表示を切り替える',
  credit:name=>name+'（新しいウィンドウで開きます）',
  position:(label,index,total)=>label+' · 全'+total+'件中'+index+'件目',
  modes:{flight:'飛行機',rail:'鉄道',road:'車・バス',walk:'徒歩',ship:'船',other:'その他'},
  parts:{
    'USA-16':'アラスカ','USA-68':'ハワイ','FXX-0':'コルシカ島','KOR-10':'済州島',
    'JPN-29':'沖縄','JPN-22':'北海道','ENG-0':'イングランド','WLS-0':'ウェールズ',
    'SCT-0':'スコットランド','NIR-0':'北アイルランド','PMD-0':'マデイラ諸島','KIR-7':'タラワ','KIR-16':'キリスィマスィ島'
  }
} satisfies Translation
