import guest from '../../sample/guest.json'

const original = new Map(guest.items.map((i) => [i.sku, i.name]))
const names: Record<string, string> = {
  CPR: 'Copper wire',
  'PPE-RSP': 'Masks',
  RBR: 'Rubber seals',
  RLY: 'Power switches',
  WRE: 'Jacketed wire',
  PSU: 'Power supplies',
  DSP: 'Displays',
  MCB: 'Circuit boards',
  ALU: 'Aluminum',
  WRP: 'Bubble wrap',
  CBL: 'Cables',
  'BRK-CIR': 'Breakers',
  BOX: 'Boxes',
  CDT: 'Conduit',
  FBR: 'Fiberglass',
  'SAF-EXT': 'Extinguishers',
  'SAF-KIT': 'First aid kits',
  'PPE-HLM': 'Hard hats',
  'BRK-ANG': 'Brackets',
  'LED-HBY': 'High bay lights',
  'LED-PNL': 'Light panels',
  'STL-WSH': 'Washers',
  'STL-NUT': 'Nuts',
  'STL-BLT': 'Bolts',
  'PPE-GLV': 'Gloves',
  PVC: 'Pipes',
  TPE: 'Tape',
  LBL: 'Label rolls',
  'STL-BAR': 'Steel bars',
  SEN: 'Sensors',
  SCR: 'Screws',
  PLT: 'Pallets',
}
const artwork = (s: string) =>
  ['PPE', 'BRK', 'LED', 'STL', 'SAF'].includes(s.slice(0, 3)) ? s.slice(0, 7) : s.split('-')[0]

export function product(sku: string, name: string) {
  // A new or renamed product can share a prefix with a sample product.
  const key = original.get(sku) === name ? artwork(sku) : ''
  return { key, name: names[key] || name }
}
