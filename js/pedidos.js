/**
 * pedidos.js — Seguimiento de pedidos por estado (pages/pedidos.html).
 * Recibido → Lavando → Secando → Listo → Entregado.
 * El estado vive en la propia venta (campo "estado"); las ventas viejas sin
 * estado se consideran entregadas.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const sesion = Auth.requerirSesion('../index.html');
  if (!sesion) return;
  document.getElementById('nombre-usuario-activo').textContent = sesion.nombre;
  Auth.aplicarPermisosNav(sesion);
  document.getElementById('boton-salir').addEventListener('click', () => {
    Auth.logout();
    window.location.href = '../index.html';
  });

  const ESTADOS = [
    { clave: 'recibido', nombre: 'Recibido', emoji: '📥', accion: 'Empezar lavado' },
    { clave: 'lavando', nombre: 'Lavando', emoji: '💧', accion: 'Pasar a secado' },
    { clave: 'secando', nombre: 'Secando', emoji: '🌬️', accion: 'Marcar listo' },
    { clave: 'listo', nombre: 'Listo', emoji: '✅', accion: 'Entregar al cliente' },
    { clave: 'entregado', nombre: 'Entregado', emoji: '🎉', accion: '' },
  ];
  const indiceEstado = (c) => ESTADOS.findIndex((e) => e.clave === c);

  const listaEl = document.getElementById('lista-pedidos');
  const chipsEl = document.getElementById('pedidos-estados');
  const vacioEl = document.getElementById('estado-vacio');
  const buscadorEl = document.getElementById('buscador-pedidos');
  const toastEl = document.getElementById('toast');

  // Rendimiento: solo se leen de la base los pedidos EN PROCESO (índice
  // "estado") y, si se abre la pestaña Entregado, los de los últimos días.
  // El detalle (prendas) se pide solo de las tarjetas que se muestran.
  const ACTIVOS = ['recibido', 'lavando', 'secando', 'listo'];
  const DIAS_ENTREGADOS = 30;
  const POR_PAGINA = 24;

  let filtro = 'pendientes';
  let limite = POR_PAGINA;
  let ventas = []; // en proceso (siempre) + entregados recientes (si se pidieron)
  let entregadosCargados = false;
  let encontradoPorNumero = null;
  const detalles = new Map(); // ventaId -> líneas (se llena bajo demanda)
  let clientes = new Map();
  const enProceso = new Set(); // ids con un cambio de estado en curso (anti doble toque)

  const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const dinero = (m) => 'Q ' + Number(m || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const estadoDe = (v) => v.estado || 'entregado';

  function hace(ms) {
    const min = Math.max(0, Math.round((Date.now() - ms) / 6e4));
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
  }

  function toast(t) {
    toastEl.textContent = t;
    toastEl.classList.add('visible');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove('visible'), 1800);
  }

  async function cargarEnProceso() {
    const grupos = await Promise.all(ACTIVOS.map((e) => DB.obtenerPorIndice(DB.STORES.VENTAS, 'estado', e)));
    const entregados = ventas.filter((v) => estadoDe(v) === 'entregado');
    ventas = grupos.flat().concat(entregados);
  }

  async function cargarEntregados() {
    if (entregadosCargados) return;
    const desde = Date.now() - DIAS_ENTREGADOS * 864e5;
    const recientes = await DB.obtenerRangoIndice(DB.STORES.VENTAS, 'fecha', desde, Date.now() + 864e5);
    const ids = new Set(ventas.map((v) => v.id));
    recientes.filter((v) => estadoDe(v) === 'entregado' && !ids.has(v.id)).forEach((v) => ventas.push(v));
    entregadosCargados = true;
  }

  async function cargar() {
    const cli = await DB.obtenerTodos(DB.STORES.CLIENTES);
    clientes = new Map(cli.map((c) => [c.id, c]));
    await cargarEnProceso();
    await pintar();
  }

  async function cargarDetalles(lista) {
    const faltan = lista.filter((v) => !detalles.has(v.id));
    await Promise.all(faltan.map(async (v) => {
      detalles.set(v.id, await DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', v.id));
    }));
  }

  function nombreCliente(v) {
    const c = v.clienteId ? clientes.get(v.clienteId) : null;
    return (c && c.nombre) || v.clienteNombre || '';
  }

  function pintarChips() {
    const cuenta = (c) => ventas.filter((v) => estadoDe(v) === c).length;
    const pend = ventas.filter((v) => estadoDe(v) !== 'entregado').length;
    const defs = [{ clave: 'pendientes', nombre: 'En proceso', emoji: '🧺', n: pend }, ...ESTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre, emoji: e.emoji, n: e.clave === 'entregado' ? null : cuenta(e.clave) }))];
    chipsEl.innerHTML = '';
    defs.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `chip-estado chip-estado--${d.clave}` + (filtro === d.clave ? ' activo' : '');
      b.innerHTML = `<span aria-hidden="true">${d.emoji}</span><span>${d.nombre}</span>${d.n == null ? '' : `<b>${d.n}</b>`}`;
      b.addEventListener('click', () => { filtro = d.clave; limite = POR_PAGINA; pintar(); });
      chipsEl.appendChild(b);
    });
  }

  let pintando = 0;
  async function pintar() {
    const turno = ++pintando;
    if (filtro === 'entregado') await cargarEntregados();
    pintarChips();
    const q = norm(buscadorEl.value.trim());
    let lista = ventas.filter((v) => (filtro === 'pendientes' ? estadoDe(v) !== 'entregado' : estadoDe(v) === filtro));
    if (q) {
      lista = lista.filter((v) => norm(`${v.numeroRecibo} ${nombreCliente(v)} ${v.clienteTelefono || ''}`).includes(q));
      // Un número de recibo se busca directo en toda la historia, no solo en lo cargado.
      if (/^\d+$/.test(q) && !lista.some((v) => String(v.numeroRecibo) === q)) {
        const v = await DB.obtenerUnoPorIndice(DB.STORES.VENTAS, 'numeroRecibo', Number(q));
        if (v) lista.unshift(v);
      }
    }
    // En proceso: lo más antiguo primero (hay que atenderlo antes). Entregados: lo más reciente primero.
    lista.sort((a, b) => (filtro === 'entregado' ? b.fecha - a.fecha : a.fecha - b.fecha));
    const visibles = lista.slice(0, limite);
    await cargarDetalles(visibles);
    if (turno !== pintando) return; // llegó otro repintado más nuevo

    listaEl.innerHTML = '';
    vacioEl.classList.toggle('oculto', lista.length > 0);
    const frag = document.createDocumentFragment();
    visibles.forEach((v) => frag.appendChild(tarjeta(v)));
    listaEl.appendChild(frag);
    if (lista.length > limite) {
      const mas = document.createElement('button');
      mas.type = 'button';
      mas.className = 'boton boton-secundario pedidos-ver-mas';
      mas.textContent = `Ver más (${lista.length - limite} pedidos)`;
      mas.addEventListener('click', () => { limite += POR_PAGINA; pintar(); });
      listaEl.appendChild(mas);
    }
  }

  function tarjeta(v) {
    const est = estadoDe(v);
    const i = indiceEstado(est);
    const info = ESTADOS[i];
    const lineas = detalles.get(v.id) || [];
    const piezas = lineas.reduce((a, l) => a + l.cantidad, 0);
    const resumen = lineas.slice(0, 4).map((l) => `${l.cantidad} × ${esc(l.nombreProducto)}${l.nota ? ` <em>(${esc(l.nota)})</em>` : ''}`).join('<br>') + (lineas.length > 4 ? `<br>… y ${lineas.length - 4} más` : '');
    const nom = nombreCliente(v);
    const urgente = lineas.some((l) => /urgente/i.test(l.nota || ''));
    const el = document.createElement('article');
    el.className = `pedido pedido--${est}` + (urgente && est !== 'entregado' ? ' pedido--urgente' : '');
    el.innerHTML = `
      <div class="pedido__cab">
        <span class="pedido__num">#${v.numeroRecibo}</span>
        <span class="pedido__estado">${info.emoji} ${info.nombre}</span>
      </div>
      <div class="pedido__cliente">${nom ? '👤 ' + esc(nom) : 'Cliente de mostrador'}${v.clienteTelefono ? ` · ${esc(v.clienteTelefono)}` : ''}</div>
      <div class="pedido__meta">${hace(v.fecha)} · ${piezas} ${piezas === 1 ? 'servicio' : 'servicios'}${urgente ? ' · ⚡ Urgente' : ''}${v.esDomicilio ? ' · 🛵 Domicilio' : ''}</div>
      <div class="pedido__lineas">${resumen}</div>
      <div class="pedido__pie">
        <strong>${dinero(v.total)}</strong>
        <div class="pedido__acciones"></div>
      </div>`;
    const acc = el.querySelector('.pedido__acciones');
    if (i > 0) {
      const atras = document.createElement('button');
      atras.type = 'button';
      atras.className = 'boton boton-secundario pedido__atras';
      atras.textContent = '↩';
      atras.title = `Regresar a ${ESTADOS[i - 1].nombre}`;
      atras.setAttribute('aria-label', atras.title);
      atras.addEventListener('click', () => cambiar(v, ESTADOS[i - 1].clave));
      acc.appendChild(atras);
    }
    if (info.accion) {
      const sig = document.createElement('button');
      sig.type = 'button';
      sig.className = 'boton boton-primario pedido__siguiente';
      sig.textContent = `${info.accion} →`;
      sig.addEventListener('click', () => cambiar(v, ESTADOS[i + 1].clave));
      acc.appendChild(sig);
    }
    return el;
  }

  async function cambiar(v, nuevo) {
    if (enProceso.has(v.id)) return; // doble toque: ya se está guardando
    enProceso.add(v.id);
    try {
      v.estado = nuevo;
      v.estadoFecha = Date.now();
      await DB.actualizar(DB.STORES.VENTAS, v);
      const e = ESTADOS[indiceEstado(nuevo)];
      toast(`${e.emoji} Pedido #${v.numeroRecibo}: ${e.nombre}`);
      if (!ventas.includes(v)) ventas.push(v);
      await pintar();
    } finally {
      enProceso.delete(v.id);
    }
  }

  let tBusca = null;
  buscadorEl.addEventListener('input', () => { clearTimeout(tBusca); tBusca = setTimeout(() => { limite = POR_PAGINA; pintar(); }, 200); });
  await cargar();
  setInterval(() => { if (!document.hidden) pintar(); }, 60000);
});
