import type { Translation } from '../language.ts'

export default {
  messages:{
    title:'Carte des voyages',
    staticTitle:'Carte des voyages · Carte du monde statique',
    keys:'Utilisez les touches crochet gauche et crochet droit pour passer au lieu précédent ou suivant. Appuyez sur Entrée pour sélectionner, sur Maj+Entrée pour afficher les lieux du groupe ou sur Échap pour quitter la navigation.',
    empty:'Aucun lieu dans la zone affichée.',
    unnamed:'Lieu sans nom',
    cluster:count=>'Groupe de '+count+(count>1 ? ' lieux' : ' lieu'),
    localError:'Impossible de charger la carte du monde. Veuillez rouvrir la carte.',
    symbolError:'Impossible d’afficher les noms de lieux et les repères.',
    mapError:'Impossible d’afficher une partie de la carte.',
    detailError:'Impossible de se connecter au service de cartographie détaillée.',
    noWebGL:'Carte statique · WebGL est indisponible. La carte détaillée et le globe ne peuvent pas s’afficher.'
  },
  unassigned:'Non défini',
  attribution:'Afficher ou masquer les sources de la carte',
  credit:name=>name+' (s’ouvre dans une nouvelle fenêtre)',
  position:(label,index,total)=>label+' · '+index+' sur '+total,
  modes:{flight:'Avion',rail:'Train',road:'Voiture ou bus',walk:'À pied',ship:'Bateau',other:'Autre'},
  parts:{
    'USA-16':'Alaska','USA-68':'Hawaï','FXX-0':'Corse','KOR-10':'Île de Jeju',
    'JPN-29':'Okinawa','JPN-22':'Hokkaidō','ENG-0':'Angleterre','WLS-0':'Pays de Galles',
    'SCT-0':'Écosse','NIR-0':'Irlande du Nord','PMD-0':'Madère','KIR-7':'Tarawa','KIR-16':'Kiritimati'
  }
} satisfies Translation
