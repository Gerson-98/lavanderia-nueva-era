/**
 * ganancia.js — Ganancia de la semana y diezmo opcional (en Reportes).
 *
 * Ganancia = lo cobrado en la semana − costo de las prendas − gastos de caja.
 *  - Lo cobrado: ventas con fecha en la semana (lunes a domingo), sin las
 *    canceladas ni lo que sigue "por cobrar" (se cuenta cuando se cobra).
 *  - Costo: cada línea guarda su costo al momento de vender
 *    (detalle.costoUnitario), así cambiar un costo no altera semanas pasadas.
 *    Lo vendido cuando la prenda aún no tenía costo usa su costo actual.
 *  - Gastos: movimientos de caja tipo "gasto" de esa semana.
 * El diezmo (10 % de la ganancia) solo se muestra si la dueña lo activa;
 * la preferencia queda en Ajustes (id 1, campo "diezmo").
 *
 * Rendimiento: una semana son decenas o cientos de ventas; se leen por el
 * índice "fecha" y su detalle por el índice "ventaId".
 */
(() => {
  const DIEZMO = 0.10;
  const cont = document.getElementById('ganancia-semana');
  if (!cont) return;

  const dinero = (m) => 'Q ' + Number(m || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = (d) => d.toLocaleDateString('es-GT', { day: 'numeric', month: 'short' });
  let semana = 0; // 0 = esta semana, -1 = la anterior…
  let diezmo = false;

  function rango(desplazamiento) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const dia = d.getDay();
    d.setDate(d.getDate() - (dia === 0 ? 6 : dia - 1) + desplazamiento * 7);
    const fin = new Date(d);
    fin.setDate(fin.getDate() + 7);
    return { inicio: d, fin };
  }

  // Costo de una línea con el costo que la prenda tiene hoy. Servicio y
  // presentación se guardan en la línea; en ventas viejas se leen del nombre
  // ("Ropa mixta (media docena) · Lavado y secado").
  function costoActual(p, l) {
    if (!p) return 0;
    const lav = Number(p.costo) || 0;
    const sec = Number(p.costoSecado) || 0;
    if (!lav && !sec) return 0;
    const nombre = l.nombreProducto || '';
    const servicio = l.servicio || (/· Lavado y secado$/.test(nombre) ? 'ambos' : /· Secado$/.test(nombre) ? 'secado' : /· Lavado$/.test(nombre) ? 'lavado' : 'ambos');
    const pres = l.presentacion || (/\(media docena\)/i.test(nombre) ? 'media' : /\(por pieza\)/i.test(nombre) ? 'pieza' : 'docena');
    const base = servicio === 'lavado' ? lav : servicio === 'secado' ? sec : lav + sec;
    if (!p.porDocena || pres === 'docena') return base;
    return Math.round(Number(((base / (pres === 'media' ? 2 : 12)) * 100).toFixed(6))) / 100; // igual que redondear() en venta.js
  }

  async function calcular(r) {
    const desde = r.inicio.getTime();
    const hasta = r.fin.getTime() - 1;
    const [ventas, movimientos] = await Promise.all([
      DB.obtenerRangoIndice(DB.STORES.VENTAS, 'fecha', desde, hasta),
      DB.obtenerRangoIndice(DB.STORES.GASTOS, 'fecha', desde, hasta),
    ]);
    const cobradas = ventas.filter((v) => !v.cancelada && v.porCobrar !== 1);
    let costo = 0;
    let sinCosto = 0;
    const [lineas, productos] = await Promise.all([
      Promise.all(cobradas.map((v) => DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', v.id))),
      DB.obtenerTodos(DB.STORES.PRODUCTOS),
    ]);
    const porId = new Map(productos.map((p) => [p.id, p]));
    lineas.flat().forEach((l) => {
      // Lo vendido antes de ponerle costo a la prenda usa el costo actual.
      const c = l.costoUnitario || costoActual(porId.get(l.productoId), l);
      if (c) costo += c * l.cantidad;
      else sinCosto += 1;
    });
    const ventasTotal = cobradas.reduce((a, v) => a + (v.total || 0), 0);
    const gastos = movimientos.filter((g) => (g.tipo || 'gasto') === 'gasto').reduce((a, g) => a + (g.monto || 0), 0);
    return { ventasTotal, n: cobradas.length, costo, gastos, ganancia: ventasTotal - costo - gastos, sinCosto };
  }

  async function pintar() {
    const r = rango(semana);
    const ultimoDia = new Date(r.fin.getTime() - 864e5);
    const titulo = semana === 0 ? 'Esta semana' : semana === -1 ? 'Semana pasada' : `Semana del ${fecha(r.inicio)}`;
    cont.innerHTML = '<p class="ganancia__cargando">Calculando…</p>';
    const x = await calcular(r);
    const neg = x.ganancia < 0;
    cont.innerHTML = `
      <div class="ganancia__cab">
        <button type="button" class="ganancia__nav" data-g="-1" aria-label="Semana anterior">‹</button>
        <div class="ganancia__titulo"><strong>💰 Ganancia · ${titulo}</strong><small>${fecha(r.inicio)} al ${fecha(ultimoDia)}</small></div>
        <button type="button" class="ganancia__nav" data-g="1" aria-label="Semana siguiente" ${semana >= 0 ? 'disabled' : ''}>›</button>
      </div>
      <dl class="ganancia__filas">
        <div><dt>Cobrado (${x.n} ${x.n === 1 ? 'venta' : 'ventas'})</dt><dd>${dinero(x.ventasTotal)}</dd></div>
        <div><dt>− Costo de las prendas</dt><dd>${dinero(x.costo)}</dd></div>
        <div><dt>− Gastos de caja</dt><dd>${dinero(x.gastos)}</dd></div>
        <div class="ganancia__total${neg ? ' ganancia__total--neg' : ''}"><dt>= Ganancia</dt><dd>${dinero(x.ganancia)}</dd></div>
        ${diezmo ? `<div class="ganancia__diezmo"><dt>🙏 Diezmo (10 %)</dt><dd>${dinero(Math.max(0, x.ganancia) * DIEZMO)}</dd></div>` : ''}
      </dl>
      ${x.sinCosto ? `<p class="ganancia__nota">ℹ️ ${x.sinCosto} ${x.sinCosto === 1 ? 'artículo vendido no tiene' : 'artículos vendidos no tienen'} costo. Ponle costo a tus prendas para que la ganancia sea exacta.</p><button type="button" class="boton boton-secundario ganancia__costos" data-poner-costos>💰 Poner costos</button>` : `<button type="button" class="ganancia__enlace" data-poner-costos>💰 Ver o cambiar costos</button>`}
      <label class="ganancia__interruptor"><input type="checkbox" class="interruptor" data-diezmo ${diezmo ? 'checked' : ''} /> Calcular el diezmo de la semana</label>`;
  }

  cont.addEventListener('click', (e) => {
    if (e.target.closest('[data-poner-costos]')) {
      if (window.PreciosRapidos) PreciosRapidos.abrir({ costos: true });
      return;
    }
    const b = e.target.closest('[data-g]');
    if (!b || b.disabled) return;
    semana = Math.min(0, semana + Number(b.dataset.g));
    pintar();
  });
  cont.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-diezmo]')) return;
    diezmo = e.target.checked;
    try {
      const aj = (await DB.obtenerPorId(DB.STORES.AJUSTES, 1)) || { id: 1 };
      aj.diezmo = diezmo;
      await DB.actualizar(DB.STORES.AJUSTES, aj);
    } catch (err) { /* se queda solo en pantalla */ }
    pintar();
  });

  window.addEventListener('productos-cambiaron', () => pintar());
  window.addEventListener('ventas-cambiaron', () => pintar());

  (async () => {
    try {
      const aj = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
      diezmo = !!(aj && aj.diezmo);
    } catch (err) { diezmo = false; }
    pintar();
  })();
})();
