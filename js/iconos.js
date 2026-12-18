/**
 * iconos.js — Ícono de cada prenda (por las palabras de su nombre).
 * Una prenda nueva toma su ícono sola; si no coincide ninguna palabra usa el
 * del grupo. Se usa en Vender, Productos y el pedido.
 */
const Iconos = (() => {
  const POR_GRUPO = { 'ropa': '👕', 'ropa de cama': '🛏️', 'zapatos': '👟' };
  const REGLAS = [
    [/niñ|bebe|bebé/, '👶'], [/saco|traje|blazer/, '🤵'], [/camis/, '👔'], [/pantal|jean/, '👖'],
    [/blanc/, '🤍'], [/interior|calzon/, '🩲'], [/calcet/, '🧦'], [/toall/, '🛁'], [/mantel/, '🍽️'],
    [/edred|cobij|frazad/, '🛏️'], [/cubrecam|sabana|sábana/, '🛌'], [/cortin/, '🪟'], [/almohad/, '💤'],
    [/zapat|tenis/, '👟'], [/vestid/, '👗'], [/chumpa|chaquet|abrigo|sueter|suéter/, '🧥'], [/peluch/, '🧸'],
    [/mochil/, '🎒'], [/gorr/, '🧢'], [/ropa/, '👕'],
  ];
  function de(p) {
    if (!p) return '🧺';
    if (p.icono) return p.icono;
    const n = String(p.nombre || '').toLowerCase();
    const sin = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const hit = REGLAS.find(([re]) => re.test(n) || re.test(sin));
    return hit ? hit[1] : POR_GRUPO[String(p.categoria || '').trim().toLowerCase()] || '🧺';
  }
  return { de };
})();
window.Iconos = Iconos;
