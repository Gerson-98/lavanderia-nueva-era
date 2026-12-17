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

  let filtro = 'pendientes';
  let ventas = [];
  let detalles = new Map();
  let clientes = new Map();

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

  async function cargar() {
    const todas = await DB.obtenerTodos(DB.STORES.VENTAS);
    const limite = Date.now() - 45 * 864e5;
    ventas = todas.filter((v) => estadoDe(v) !== 'entregado' || v.fecha >= limite);
    const [det, cli] = await Promise.all([DB.obtenerTodos(DB.STORES.DETALLE_VENTA), DB.obtenerTodos(DB.STORES.CLIENTES)]);
    const ids = new Set(ventas.map((v) => v.id));
    detalles = new Map();
    det.forEach((d) => { if (ids.has(d.ventaId)) { if (!detalles.has(d.ventaId)) detalles.set(d.ventaId, []); detalles.get(d.ventaId).push(d); } });
    clientes = new Map(cli.map((c) => [c.id, c]));
    pintar();
  }

  function nombreCliente(v) {
    const c = v.clienteId ? clientes.get(v.clienteId) : null;
    return (c && c.nombre) || v.clienteNombre || '';
  }

  function pintarChips() {
    const cuenta = (c) => ventas.filter((v) => estadoDe(v) === c).length;
    const pend = ventas.filter((v) => estadoDe(v) !== 'entregado').length;
    const defs = [{ clave: 'pendientes', nombre: 'En proceso', emoji: '🧺', n: pend }, ...ESTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre, emoji: e.emoji, n: cuenta(e.clave) }))];
    chipsEl.innerHTML = '';
    defs.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `chip-estado chip-estado--${d.clave}` + (filtro === d.clave ? ' activo' : '');
      b.innerHTML = `<span aria-hidden="true">${d.emoji}</span><span>${d.nombre}</span><b>${d.n}</b>`;
      b.addEventListener('click', () => { filtro = d.clave; pintar(); });
      chipsEl.appendChild(b);
    });
  }

  function pintar() {
    pintarChips();
    const q = norm(buscadorEl.value.trim());
    let lista = ventas.filter((v) => (filtro === 'pendientes' ? estadoDe(v) !== 'entregado' : estadoDe(v) === filtro));
    if (q) {
      lista = lista.filter((v) => norm(`${v.numeroRecibo} ${nombreCliente(v)} ${v.clienteTelefono || ''}`).includes(q));
    }
    // En proceso: lo más antiguo primero (hay que atenderlo antes). Entregados: lo más reciente primero.
    lista.sort((a, b) => (filtro === 'entregado' ? b.fecha - a.fecha : a.fecha - b.fecha));
    if (filtro === 'entregado') lista = lista.slice(0, 60);

    listaEl.innerHTML = '';
    vacioEl.classList.toggle('oculto', lista.length > 0);
    lista.forEach((v) => listaEl.appendChild(tarjeta(v)));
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
    v.estado = nuevo;
    v.estadoFecha = Date.now();
    await DB.actualizar(DB.STORES.VENTAS, v);
    const e = ESTADOS[indiceEstado(nuevo)];
    toast(`${e.emoji} Pedido #${v.numeroRecibo}: ${e.nombre}`);
    pintar();
  }

  buscadorEl.addEventListener('input', pintar);
  await cargar();
  setInterval(pintar, 60000);
});
