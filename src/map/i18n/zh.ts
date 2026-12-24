import type { Translation } from '../language.ts'

export default {
  messages:{
    title:'旅行地图',
    staticTitle:'旅行地图 · 静态世界地图',
    keys:'按左右方括号键切换到上一个或下一个地点，按 Enter 选择，按 Shift+Enter 查看聚合标记中的地点列表，按 Esc 取消焦点。',
    empty:'当前地图范围内没有地点。',
    unnamed:'未命名地点',
    cluster:count=>'聚合标记，共 '+count+' 个地点',
    localError:'无法加载世界地图。请重新打开地图。',
    symbolError:'无法绘制地名和标记。',
    mapError:'部分地图无法显示。',
    detailError:'无法连接到详细地图服务。',
    noWebGL:'静态地图 · WebGL 不可用，无法显示详细地图和地球仪。'
  },
  shortNames:{CD:'刚果（金）',CG:'刚果（布）',TW:'台湾',HK:'香港',MO:'澳门'},
  unassigned:'未指定',
  attribution:'显示或隐藏地图来源',
  credit:name=>name+'（在新窗口中打开）',
  position:(label,index,total)=>label+' · 第 '+index+' 个，共 '+total+' 个',
  modes:{flight:'飞机',rail:'火车',road:'汽车或巴士',walk:'步行',ship:'船',other:'其他'},
  parts:{
    'USA-16':'阿拉斯加','USA-68':'夏威夷','FXX-0':'科西嘉岛','KOR-10':'济州岛',
    'JPN-29':'冲绳','JPN-22':'北海道','ENG-0':'英格兰','WLS-0':'威尔士',
    'SCT-0':'苏格兰','NIR-0':'北爱尔兰','PMD-0':'马德拉群岛','KIR-7':'塔拉瓦','KIR-16':'基里蒂马蒂岛'
  }
} satisfies Translation
