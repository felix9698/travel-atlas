import type { Translation } from '../language.ts'

export default {
  messages:{
    title:'Mapa de viajes',
    staticTitle:'Mapa de viajes · Mapa del mundo estático',
    keys:'Usa las teclas de corchete izquierdo y derecho para ir al lugar anterior o al siguiente. Pulsa Intro para seleccionar, Mayús+Intro para ver los lugares del grupo o Esc para quitar el foco.',
    empty:'No hay lugares en la zona visible.',
    unnamed:'Lugar sin nombre',
    cluster:count=>count===1 ? 'Grupo de 1 lugar' : 'Grupo de '+count+' lugares',
    localError:'No se pudo cargar el mapa del mundo. Vuelve a abrir el mapa.',
    symbolError:'No se pudieron dibujar los nombres de los lugares ni los marcadores.',
    mapError:'No se pudo mostrar una parte del mapa.',
    detailError:'No se pudo conectar con el servicio de mapas detallados.',
    noWebGL:'Mapa estático · WebGL no está disponible, por lo que no se pueden mostrar el mapa detallado ni el globo.'
  },
  unassigned:'Sin especificar',
  attribution:'Mostrar u ocultar las fuentes del mapa',
  credit:name=>name+' (se abre en una ventana nueva)',
  position:(label,index,total)=>label+' · '+index+' de '+total,
  modes:{flight:'Avión',rail:'Tren',road:'Coche o bus',walk:'A pie',ship:'Barco',other:'Otro'},
  parts:{
    'USA-16':'Alaska','USA-68':'Hawái','FXX-0':'Córcega','KOR-10':'Isla de Jeju',
    'JPN-29':'Okinawa','JPN-22':'Hokkaidō','ENG-0':'Inglaterra','WLS-0':'Gales',
    'SCT-0':'Escocia','NIR-0':'Irlanda del Norte','PMD-0':'Madeira','KIR-7':'Tarawa','KIR-16':'Kiritimati'
  }
} satisfies Translation
