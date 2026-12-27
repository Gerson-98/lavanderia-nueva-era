/**
 * reportes.js — Reportes (pages/reportes.html), solo administración.
 *
 * Una sola cuenta: Vendido − Gastos = Te quedó, por día, semana, mes o fechas.
 *  - Vendido: lo cobrado en el período (campo "fecha" de la venta), sin las
 *    eliminadas ni lo que sigue "por cobrar" (cuenta el día en que se paga).
 *  - Gastos: todo lo del almacén "gastos" de tipo gasto. Hay de dos clases:
 *    los anotados aquí (sin cajaId: luz, empleados… no tocan el efectivo de la
 *    caja) y los registrados en Caja (con cajaId: solo se cambian en Caja).
 *  - Diezmo: 10 % de lo que quedó, solo si la dueña lo activa (Ajustes.diezmo).
 *
 * Rendimiento: solo se lee el período elegido, por el índice "fecha"; las
 * listas se pintan de 31 en 31 y el detalle de una venta al abrirla.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const sesion = Auth.requerirAdmin('../index.html', 'inicio.html');
  if (!sesion) return;

  const $ = (id) => document.getElementById(id);
  $('nombre-usuario-activo').textContent = sesion.nombre;
  $('boton-salir').addEventListener('click', () => {
    Auth.logout();
    window.location.href = '../index.html';
  });

  const POR_PAGINA = 31;
  const TIPOS = [['👩‍💼', 'Empleados'], ['💡', 'Luz'], ['🚰', 'Agua'], ['🧴', 'Jabón'], ['🏠', 'Alquiler'], ['✏️', 'Otro']];

  // ---------- Utilidades ----------
  const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  const dinero = (n) => (n < 0 ? '− ' : '') + 'Q ' + Math.abs(n).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sumar = (lista, campo) => Math.round(lista.reduce((a, x) => a + (x[campo] || 0), 0) * 100) / 100;
  const dia0 = (f) => { const d = new Date(f); d.setHours(0, 0, 0, 0); return d; };
  const masDias = (f, n) => { const d = dia0(f); d.setDate(d.getDate() + n); return d; };
  const lunes = (f) => masDias(f, -((dia0(f).getDay() + 6) % 7));
  const iso = (f) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  // "yyyy-mm-dd" como fecha LOCAL (new Date('yyyy-mm-dd') la corre un día).
  const deIso = (t) => { const [a, m, d] = t.split('-').map(Number); return new Date(a, m - 1, d || 1); };
  const texto = (f, op) => { const t = new Date(f).toLocaleDateString('es-GT', op); return t.charAt(0).toUpperCase() + t.slice(1); };
  const hora = (f) => new Date(f).toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' });
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  let tToast = null;
  function toast(t) {
    $('toast').textContent = t;
    $('toast').classList.add('visible');
    clearTimeout(tToast);
    tToast = setTimeout(() => $('toast').classList.remove('visible'), 2600);
  }

  // ---------- Período elegido ----------
  let periodo = 'dia';
  let ancla = dia0(Date.now()); // cualquier día dentro del período
  let desde = masDias(ancla, -6);
  let hasta = ancla;

  // { inicio, fin } con fin exclusivo.
  function rango() {
    if (periodo === 'semana') { const l = lunes(ancla); return { inicio: l, fin: masDias(l, 7) }; }
    if (periodo === 'mes') return { inicio: new Date(ancla.getFullYear(), ancla.getMonth(), 1), fin: new Date(ancla.getFullYear(), ancla.getMonth() + 1, 1) };
    if (periodo === 'fechas') return { inicio: desde, fin: masDias(hasta, 1) };
    return { inicio: ancla, fin: masDias(ancla, 1) };
  }

  function titulo({ inicio, fin }) {
    const corto = (f) => new Date(f).toLocaleDateString('es-GT', { day: 'numeric', month: 'short' });
    if (periodo === 'mes') return texto(inicio, { month: 'long', year: 'numeric' });
    if (periodo === 'semana') return `${corto(inicio)} al ${corto(masDias(fin, -1))}`;
    const dif = Math.round((dia0(Date.now()) - ancla) / 864e5);
    if (dif === 0) return `Hoy, ${corto(ancla)}`;
    if (dif === 1) return `Ayer, ${corto(ancla)}`;
    return texto(ancla, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function mover(n) {
    if (periodo === 'mes') ancla = new Date(ancla.getFullYear(), ancla.getMonth() + n, 1);
    else ancla = masDias(ancla, n * (periodo === 'semana' ? 7 : 1));
    cargar();
  }

  // ---------- Datos y cuenta ----------
  let ventas = [];
  let gastos = [];
  let lista = 'ventas';
  let limite = POR_PAGINA;
  let verDiezmo = false;
  let turno = 0;
  const diasAbiertos = new Set();
  const ventasAbiertas = new Set();

  const cuenta = (v) => !v.cancelada && v.porCobrar !== 1;

  async function cargar({ conservar = false } = {}) {
    const miTurno = ++turno;
    const r = rango();
    if (!conservar) { limite = POR_PAGINA; diasAbiertos.clear(); ventasAbiertas.clear(); }

    // Controles
    document.querySelectorAll('#rep-periodos .segmento').forEach((b) => b.classList.toggle('activo', b.dataset.periodo === periodo));
    $('rep-nav').classList.toggle('oculto', periodo === 'fechas');
    $('rep-rango').classList.toggle('oculto', periodo !== 'fechas');
    $('rep-elegir-mes').classList.toggle('oculto', periodo !== 'mes');
    $('rep-elegir-dia').classList.toggle('oculto', periodo === 'mes');
    $('rep-titulo').textContent = titulo(r);
    $('rep-despues').disabled = r.fin.getTime() > Date.now();
    const hoy = iso(new Date());
    [$('rep-elegir-dia'), $('rep-desde'), $('rep-hasta')].forEach((i) => { i.max = hoy; });
    $('rep-elegir-mes').max = hoy.slice(0, 7);
    $('rep-elegir-dia').value = iso(ancla);
    $('rep-elegir-mes').value = iso(ancla).slice(0, 7);
    $('rep-desde').value = iso(desde);
    $('rep-hasta').value = iso(hasta);

    const a = r.inicio.getTime();
    const b = r.fin.getTime() - 1;
    const [vs, gs] = await Promise.all([
      DB.obtenerRangoIndice(DB.STORES.VENTAS, 'fecha', a, b),
      DB.obtenerRangoIndice(DB.STORES.GASTOS, 'fecha', a, b),
    ]);
    if (miTurno !== turno) return; // ya se eligió otro período
    ventas = vs.sort((x, y) => y.fecha - x.fecha);
    gastos = gs.filter((g) => (g.tipo || 'gasto') === 'gasto').sort((x, y) => y.fecha - x.fecha);
    pintar();
  }

  function pintar() {
    const vendido = sumar(ventas.filter(cuenta), 'total');
    const gastado = sumar(gastos, 'monto');
    const queda = Math.round((vendido - gastado) * 100) / 100;
    $('rep-vendido').textContent = dinero(vendido);
    $('rep-gastos').textContent = dinero(gastado);
    $('rep-queda').textContent = dinero(queda);
    $('rep-queda-caja').classList.toggle('rep__cuenta--falta', queda < 0);
    $('rep-diezmo-caja').classList.toggle('oculto', !verDiezmo);
    $('rep-diezmo').textContent = dinero(Math.round(Math.max(0, queda) * 10) / 100);
    const debe = sumar(ventas.filter((v) => !v.cancelada && v.porCobrar === 1), 'total');
    $('rep-pendiente').classList.toggle('oculto', !debe);
    $('rep-pendiente').textContent = `Por cobrar: ${dinero(debe)} (aún no está sumado)`;
    pintarLista();
  }

  // ---------- Listas ----------
  function pintarLista() {
    document.querySelectorAll('#rep-listas .segmento').forEach((b) => b.classList.toggle('activo', b.dataset.lista === lista));
    const cont = $('rep-lista');
    cont.innerHTML = '';
    let filas;
    if (lista === 'gastos') filas = gastos.map((g) => () => filaGasto(g));
    else if (periodo === 'dia') filas = ventas.map((v) => () => filaVenta(v));
    else {
      const porDia = new Map();
      ventas.forEach((v) => {
        const k = dia0(v.fecha).getTime();
        if (!porDia.has(k)) porDia.set(k, []);
        porDia.get(k).push(v);
      });
      filas = [...porDia].map(([k, vs]) => () => filaDia(k, vs));
    }
    if (!filas.length) {
      cont.innerHTML = `<p class="rep__vacio">${lista === 'gastos' ? 'No hay gastos anotados en estas fechas.' : 'No hay ventas en estas fechas.'}</p>`;
    }
    filas.slice(0, limite).forEach((f) => cont.appendChild(f()));
    $('rep-mas').classList.toggle('oculto', filas.length <= limite);
  }

  function fila(clase, izquierda, abajo, monto, chevron) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `rep-fila ${clase}`;
    b.innerHTML = `<span class="rep-fila__txt"><strong>${izquierda}</strong>${abajo ? `<small>${abajo}</small>` : ''}</span><span class="rep-fila__monto">${monto}</span><span class="rep-fila__chev" aria-hidden="true">${chevron ? '›' : ''}</span>`;
    return b;
  }

  function filaDia(k, vs) {
    const caja = document.createElement('div');
    const pagadas = vs.filter(cuenta);
    const debe = vs.filter((v) => !v.cancelada && v.porCobrar === 1).length;
    const abajo = [plural(pagadas.length, 'venta', 'ventas'), debe ? `${debe} por cobrar` : ''].filter(Boolean).join(' · ');
    const b = fila('', esc(texto(k, { weekday: 'long', day: 'numeric', month: 'short' })), abajo, dinero(sumar(pagadas, 'total')), true);
    const abrir = () => {
      const abierto = diasAbiertos.has(k);
      b.classList.toggle('abierta', abierto);
      b.setAttribute('aria-expanded', abierto);
      if (abierto) {
        const d = document.createElement('div');
        d.className = 'rep-dia';
        vs.forEach((v) => d.appendChild(filaVenta(v)));
        caja.appendChild(d);
      } else if (caja.children[1]) caja.children[1].remove();
    };
    b.addEventListener('click', () => { if (!diasAbiertos.delete(k)) diasAbiertos.add(k); abrir(); });
    caja.appendChild(b);
    abrir();
    return caja;
  }

  function filaVenta(v) {
    const caja = document.createElement('div');
    const debe = v.porCobrar === 1 && !v.cancelada;
    const estado = v.cancelada ? `Eliminada${v.canceladaPor ? ' por ' + esc(v.canceladaPor) : ''}` : debe ? 'Por cobrar' : hora(v.fecha);
    const b = fila(v.cancelada ? 'rep-fila--eliminada' : debe ? 'rep-fila--debe' : '', `#${v.numeroRecibo} ${esc((v.clienteNombre || '').trim() || 'Sin nombre')}`, estado, dinero(v.total || 0), !v.cancelada);
    caja.appendChild(b);
    if (v.cancelada) { b.disabled = true; return caja; }
    const abrir = async () => {
      const abierta = ventasAbiertas.has(v.id);
      b.classList.toggle('abierta', abierta);
      b.setAttribute('aria-expanded', abierta);
      if (!abierta) { if (caja.children[1]) caja.children[1].remove(); return; }
      const lineas = await DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', v.id);
      if (!ventasAbiertas.has(v.id) || caja.children[1]) return;
      const d = document.createElement('div');
      d.className = 'rep-venta';
      d.innerHTML = `
        <ul class="plista__lineas">${lineas.map((l) => `<li><span>${l.cantidad} × ${esc(l.nombreProducto)}</span><span>${dinero(l.subtotal != null ? l.subtotal : (l.precioUnitario + (l.extra || 0)) * l.cantidad)}</span></li>`).join('') || '<li>Sin detalle</li>'}</ul>
        <div class="rep-venta__acciones">
          <button type="button" class="boton boton-secundario" data-recibo>🧾 Ver recibo</button>
          <button type="button" class="boton boton-secundario boton-eliminar rep-venta__eliminar" data-eliminar>🗑️ Eliminar venta</button>
        </div>`;
      d.querySelector('[data-recibo]').addEventListener('click', async () => Recibo.abrir(await Recibo.armar(v)));
      d.querySelector('[data-eliminar]').addEventListener('click', () => eliminarVenta(v));
      caja.appendChild(d);
    };
    b.addEventListener('click', () => { if (!ventasAbiertas.delete(v.id)) ventasAbiertas.add(v.id); abrir(); });
    abrir();
    return caja;
  }

  function filaGasto(g) {
    const deCaja = g.cajaId != null;
    const b = fila('', esc(g.descripcion || 'Gasto'), esc(texto(g.fecha, { day: 'numeric', month: 'short', year: 'numeric' })) + (deCaja ? ' · anotado en Caja' : ''), dinero(g.monto || 0), !deCaja);
    if (deCaja) b.disabled = true;
    else b.addEventListener('click', () => abrirGasto(g));
    return b;
  }

  // La venta no se borra: queda marcada, con quién la eliminó y cuándo.
  async function eliminarVenta(v) {
    if (!window.confirm(`¿Eliminar la venta #${v.numeroRecibo} por ${dinero(v.total || 0)}?\nYa no se sumará y no se puede deshacer.`)) return;
    const quien = await Pin.pedir('Eliminar venta', 'admin');
    if (!quien) return;
    try {
      // Se lee de nuevo: pudo cobrarse o entregarse mientras esta pantalla estaba abierta.
      const actual = (await DB.obtenerPorId(DB.STORES.VENTAS, v.id)) || v;
      if (!actual.cancelada) {
        await DB.actualizar(DB.STORES.VENTAS, { ...actual, cancelada: true, fechaCancelacion: Date.now(), motivoCancelacion: '', canceladaPor: quien.nombre });
      }
      toast(`Venta #${v.numeroRecibo} eliminada`);
      await cargar({ conservar: true });
    } catch (err) {
      toast('No se pudo eliminar. Intenta de nuevo.');
    }
  }

  // ---------- Anotar / cambiar un gasto ----------
  let gastoActual = null;
  let tipoGasto = '';
  let guardando = false;
  $('gasto-tipos').innerHTML = TIPOS.map(([i, n]) => `<button type="button" class="rep-gasto__tipo" data-tipo="${n}"><span aria-hidden="true">${i}</span>${n}</button>`).join('');

  function elegirTipo(t) {
    tipoGasto = t;
    document.querySelectorAll('.rep-gasto__tipo').forEach((b) => b.classList.toggle('activo', b.dataset.tipo === t));
    $('gasto-campo-otro').classList.toggle('oculto', t !== 'Otro');
  }
  const errorGasto = (t) => { $('gasto-error').textContent = t; $('gasto-error').classList.toggle('visible', !!t); };

  function abrirGasto(g = null) {
    gastoActual = g;
    errorGasto('');
    $('gasto-titulo').textContent = g ? 'Cambiar gasto' : 'Anotar gasto';
    $('gasto-eliminar').classList.toggle('oculto', !g);
    const conocido = g && TIPOS.some(([, n]) => n === g.descripcion && n !== 'Otro');
    elegirTipo(g ? (conocido ? g.descripcion : 'Otro') : '');
    $('gasto-otro').value = g && !conocido ? g.descripcion : '';
    $('gasto-monto').value = g ? g.monto : '';
    // Fecha sugerida: hoy; si se está viendo un período pasado, su último día.
    const ultimo = masDias(rango().fin, -1);
    const hoy = dia0(Date.now());
    $('gasto-fecha').max = iso(hoy);
    $('gasto-fecha').value = iso(g ? new Date(g.fecha) : ultimo < hoy ? ultimo : hoy);
    $('fondo-gasto').classList.remove('oculto');
  }
  const cerrarGasto = () => { $('fondo-gasto').classList.add('oculto'); gastoActual = null; };

  $('form-gasto').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (guardando) return;
    const descripcion = tipoGasto === 'Otro' ? $('gasto-otro').value.trim().replace(/\s+/g, ' ') : tipoGasto;
    // "1,200.50" y "25,50" se entienden igual que los escribe la gente.
    let t = $('gasto-monto').value.replace(/[Qq\s]/g, '');
    t = /,\d{1,2}$/.test(t) && !t.includes('.') ? t.replace(',', '.') : t.replace(/,/g, '');
    const monto = /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
    if (!tipoGasto) return errorGasto('Elige en qué se gastó.');
    if (!descripcion) return errorGasto('Escribe en qué se gastó.');
    if (!(monto > 0)) return errorGasto('Escribe cuánto fue, por ejemplo 150.');
    if (!$('gasto-fecha').value) return errorGasto('Elige el día del gasto.');
    const dia = deIso($('gasto-fecha').value);
    if (dia > Date.now()) return errorGasto('Ese día todavía no llega.');
    guardando = true;
    try {
      const mismoDia = gastoActual && iso(new Date(gastoActual.fecha)) === iso(dia);
      const fecha = mismoDia ? gastoActual.fecha : iso(dia) === iso(new Date()) ? Date.now() : dia.getTime() + 12 * 36e5;
      if (gastoActual) await DB.actualizar(DB.STORES.GASTOS, { ...gastoActual, descripcion, monto, fecha });
      else await DB.agregar(DB.STORES.GASTOS, { fecha, usuarioId: sesion.id, descripcion, monto, tipo: 'gasto', creadoEn: Date.now() });
      cerrarGasto();
      lista = 'gastos';
      const r = rango();
      const fuera = fecha < r.inicio.getTime() || fecha >= r.fin.getTime();
      toast(fuera ? `✓ ${descripcion} guardado el ${texto(fecha, { day: 'numeric', month: 'long' }).toLowerCase()}` : `✓ ${descripcion}: ${dinero(monto)}`);
      await cargar({ conservar: true });
    } catch (err) {
      errorGasto('No se pudo guardar. Intenta de nuevo.');
    } finally {
      guardando = false;
    }
  });

  $('gasto-eliminar').addEventListener('click', async () => {
    const g = gastoActual;
    if (!g || !window.confirm(`¿Eliminar el gasto "${g.descripcion}" de ${dinero(g.monto)}?`)) return;
    try {
      await DB.eliminar(DB.STORES.GASTOS, g.id);
      cerrarGasto();
      toast('Gasto eliminado');
      await cargar({ conservar: true });
    } catch (err) {
      errorGasto('No se pudo eliminar. Intenta de nuevo.');
    }
  });

  // ---------- Eventos ----------
  $('gasto-tipos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tipo]');
    if (!b) return;
    elegirTipo(b.dataset.tipo);
    errorGasto('');
    $(tipoGasto === 'Otro' ? 'gasto-otro' : 'gasto-monto').focus();
  });
  $('gasto-cerrar').addEventListener('click', cerrarGasto);
  $('fondo-gasto').addEventListener('click', (e) => { if (e.target === $('fondo-gasto')) cerrarGasto(); });
  $('rep-anotar').addEventListener('click', () => abrirGasto());
  $('rep-antes').addEventListener('click', () => mover(-1));
  $('rep-despues').addEventListener('click', () => mover(1));
  $('rep-mas').addEventListener('click', () => { limite += POR_PAGINA; pintarLista(); });
  $('rep-periodos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-periodo]');
    if (!b) return;
    periodo = b.dataset.periodo;
    cargar();
  });
  $('rep-listas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lista]');
    if (!b) return;
    lista = b.dataset.lista;
    limite = POR_PAGINA;
    pintarLista();
  });
  // El calendario está invisible sobre el título: un toque lo abre.
  [$('rep-elegir-dia'), $('rep-elegir-mes')].forEach((i) => {
    i.addEventListener('click', () => { try { i.showPicker(); } catch (err) { /* el navegador lo abre solo */ } });
    i.addEventListener('change', () => {
      if (!i.value) return;
      const f = deIso(i.value);
      ancla = f > Date.now() ? dia0(Date.now()) : f;
      cargar();
    });
  });
  $('rep-desde').addEventListener('change', () => {
    if (!$('rep-desde').value) return;
    desde = deIso($('rep-desde').value);
    if (desde > hasta) hasta = desde;
    cargar();
  });
  $('rep-hasta').addEventListener('change', () => {
    if (!$('rep-hasta').value) return;
    hasta = deIso($('rep-hasta').value);
    if (hasta < desde) desde = hasta;
    cargar();
  });
  $('rep-ver-diezmo').addEventListener('change', async (e) => {
    verDiezmo = e.target.checked;
    pintar();
    try {
      const aj = (await DB.obtenerPorId(DB.STORES.AJUSTES, 1)) || { id: 1 };
      await DB.actualizar(DB.STORES.AJUSTES, { ...aj, diezmo: verDiezmo });
    } catch (err) { /* se queda solo en pantalla */ }
  });

  try {
    const aj = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
    verDiezmo = !!(aj && aj.diezmo);
  } catch (err) { verDiezmo = false; }
  $('rep-ver-diezmo').checked = verDiezmo;
  await cargar();
});
