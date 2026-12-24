import type { Translation } from '../language.ts'

export default {
  messages:{
    title:'Travel map',
    staticTitle:'Travel map · Static world map',
    keys:'Use the square bracket keys to go to the previous or next place. Press Enter to select, Shift+Enter to list places in a cluster, or Esc to clear focus.',
    empty:'No places are visible on the map.',
    unnamed:'Unnamed place',
    cluster:count=>count===1 ? 'Cluster of 1 place' : 'Cluster of '+count+' places',
    localError:'The world map couldn’t load. Please reopen the map.',
    symbolError:'Place names and pins couldn’t be drawn.',
    mapError:'Part of the map couldn’t be displayed.',
    detailError:'Couldn’t connect to the detailed map service.',
    noWebGL:'Static map · WebGL is unavailable, so the detailed map and globe can’t be displayed.'
  },
  unassigned:'Unassigned',
  attribution:'Show or hide map credits',
  credit:name=>name+' (opens in a new window)',
  position:(label,index,total)=>label+' · '+index+' of '+total,
  modes:{flight:'Plane',rail:'Train',road:'Car or bus',walk:'On foot',ship:'Boat',other:'Other'},
  parts:{
    'USA-16':'Alaska','USA-68':'Hawaii','FXX-0':'Corsica','KOR-10':'Jeju Island',
    'JPN-29':'Okinawa','JPN-22':'Hokkaido','ENG-0':'England','WLS-0':'Wales',
    'SCT-0':'Scotland','NIR-0':'Northern Ireland','PMD-0':'Madeira','KIR-7':'Tarawa','KIR-16':'Kiritimati'
  }
} satisfies Translation
