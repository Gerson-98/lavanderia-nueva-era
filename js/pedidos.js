/**
 * pedidos.js — Seguimiento de pedidos (pages/pedidos.html).
 *
 * Lavando → Secando → Listo → Entregado. Un pedido nuevo entra directo a
 * "Lavando" (los viejos con estado "recibido" se muestran como Lavando).
 *
 * Vista en LISTA: una fila por pedido (#, cliente, entrega, estado, total).
 * Al tocar una fila se despliega su detalle y sus botones; así la pantalla
 * queda tranquila aunque haya muchos pedidos.
 *
 * Registro: cada cambio de estado se anota en v.historial
 * ({ estado, fecha, usuarioId, nombre }). Entregar y cobrar piden código de
 * vendedor (ver Pin.pedir), para saber quién lo hizo.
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
    { clave: 'lavando', nombre: 'Lavando', emoji: '💧', accion: 'Entregar' },
    { clave: 'secando', nombre: 'Secando', emoji: '🌬️', accion: 'Entregar' },
    { clave: 'listo', nombre: 'Listo', emoji: '✅', accion: 'Entregar' },
    { clave: 'entregado', nombre: 'Entregado', emoji: '🎉', accion: '' },
  ];
  const indiceEstado = (c) => ESTADOS.findIndex((e) => e.clave === c);

  const listaEl = document.getElementById('lista-pedidos');
  const chipsEl = document.getElementById('pedidos-estados');
  const vacioEl = document.getElementById('estado-vacio');
  const buscadorEl = document.getElementById('buscador-pedidos');
  const toastEl = document.getElementById('toast');

  // Rendimiento: solo se leen de la base los pedidos EN PROCESO (índice
  // "estado"), lo "por cobrar" (índice "porCobrar") y, si se abre la pestaña
  // Entregado, los de los últimos días. El detalle (prendas) se pide solo de
  // las filas visibles.
  const ACTIVOS = ['recibido', 'lavando', 'secando', 'listo'];
  const DIAS_ENTREGADOS = 30;
  const POR_PAGINA = 30;

  let filtro = 'pendientes';
  let limite = POR_PAGINA;
  let ventas = [];
  let entregadosCargados = false;
  const detalles = new Map(); // ventaId -> líneas
  const abiertos = new Set(); // filas desplegadas
  let clientes = new Map();
  let usuarios = new Map();
  const enProceso = new Set(); // anti doble toque por pedido
  let negocio = { telefonoNegocio: '', direccionNegocio: '' };

  const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const dinero = (m) => 'Q ' + Number(m || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const estadoDe = (v) => { const e = v.estado || 'entregado'; return e === 'recibido' ? 'lavando' : e; };
  const hora = (ms) => new Date(ms).toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' });
  const fechaCorta = (ms) => new Date(ms).toLocaleDateString('es-GT', { weekday: 'short', day: 'numeric', month: 'short' });

  function toast(t) {
    toastEl.textContent = t;
    toastEl.classList.add('visible');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove('visible'), Math.max(2200, t.length * 60));
  }

  async function cargarEnProceso() {
    const [grupos, porCobrar] = await Promise.all([
      Promise.all(ACTIVOS.map((e) => DB.obtenerPorIndice(DB.STORES.VENTAS, 'estado', e))),
      DB.obtenerPorIndice(DB.STORES.VENTAS, 'porCobrar', 1),
    ]);
    const mapa = new Map();
    [...ventas.filter((v) => estadoDe(v) === 'entregado' && v.porCobrar !== 1), ...porCobrar, ...grupos.flat()]
      .filter((v) => !v.cancelada)
      .forEach((v) => mapa.set(v.id, v));
    ventas = [...mapa.values()];
  }

  async function cargarEntregados() {
    if (entregadosCargados) return;
    const desde = Date.now() - DIAS_ENTREGADOS * 864e5;
    const recientes = await DB.obtenerRangoIndice(DB.STORES.VENTAS, 'fecha', desde, Date.now() + 864e5);
    const ids = new Set(ventas.map((v) => v.id));
    recientes.filter((v) => estadoDe(v) === 'entregado' && !v.cancelada && !ids.has(v.id)).forEach((v) => ventas.push(v));
    entregadosCargados = true;
  }

  async function cargar() {
    const [cli, usu] = await Promise.all([DB.obtenerTodos(DB.STORES.CLIENTES), DB.obtenerTodos(DB.STORES.USUARIOS)]);
    clientes = new Map(cli.map((c) => [c.id, c]));
    usuarios = new Map(usu.map((u) => [u.id, u.nombre]));
    try {
      const aj = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
      negocio = { telefonoNegocio: (aj && aj.telefonoNegocio) || '', direccionNegocio: (aj && aj.direccionNegocio) || '' };
    } catch (e) { /* sin ajustes */ }
    await cargarEnProceso();
    await pintar();
  }

  async function cargarDetalles(lista) {
    const faltan = lista.filter((v) => !detalles.has(v.id));
    await Promise.all(faltan.map(async (v) => {
      detalles.set(v.id, await DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', v.id));
    }));
  }

  const clienteDe = (v) => (v.clienteId ? clientes.get(v.clienteId) : null);
  const nombreCliente = (v) => { const c = clienteDe(v); return (c && c.nombre) || v.clienteNombre || ''; };
  const telefonoDe = (v) => { const c = clienteDe(v); return v.clienteTelefono || (c && c.telefono) || ''; };
  const nombreUsuario = (id, respaldo) => (id != null && usuarios.get(id)) || respaldo || '';

  function pintarChips() {
    const cuenta = (c) => ventas.filter((v) => estadoDe(v) === c).length;
    const pend = ventas.filter((v) => estadoDe(v) !== 'entregado').length;
    const porCobrarN = ventas.filter((v) => v.porCobrar === 1).length;
    const defs = [
      { clave: 'pendientes', nombre: 'En proceso', emoji: '🧺', n: pend },
      ...ESTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre, emoji: e.emoji, n: e.clave === 'entregado' ? null : cuenta(e.clave) })),
      { clave: 'porcobrar', nombre: 'Por cobrar', emoji: '⏳', n: porCobrarN },
    ];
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
    let lista = ventas.filter((v) => (filtro === 'pendientes' ? estadoDe(v) !== 'entregado' : filtro === 'porcobrar' ? v.porCobrar === 1 : estadoDe(v) === filtro));
    if (q) {
      lista = lista.filter((v) => norm(`${v.numeroRecibo} ${nombreCliente(v)} ${telefonoDe(v)}`).includes(q));
      // Un número de recibo se busca en toda la historia, no solo en lo cargado.
      if (/^\d+$/.test(q) && !lista.some((v) => String(v.numeroRecibo) === q)) {
        const v = await DB.obtenerUnoPorIndice(DB.STORES.VENTAS, 'numeroRecibo', Number(q));
        if (v && !v.cancelada) lista.unshift(v);
      }
    }
    // En proceso: primero lo que se entrega antes. Entregados: lo más reciente primero.
    const clave = (v) => v.fechaEntrega || v.fechaPedido || v.fecha;
    lista.sort((a, b) => (filtro === 'entregado' ? b.fecha - a.fecha : clave(a) - clave(b) || a.id - b.id));
    const visibles = lista.slice(0, limite);
    await cargarDetalles(visibles);
    if (turno !== pintando) return;

    listaEl.innerHTML = '';
    vacioEl.classList.toggle('oculto', lista.length > 0);
    if (!lista.length) return;
    const frag = document.createDocumentFragment();
    if (filtro === 'porcobrar') {
      const suma = lista.reduce((a, v) => a + (v.total || 0), 0);
      const r = document.createElement('div');
      r.className = 'pedidos-resumen';
      r.innerHTML = `⏳ <strong>${lista.length}</strong> ${lista.length === 1 ? 'pedido' : 'pedidos'} por cobrar · <strong>${dinero(suma)}</strong>`;
      frag.appendChild(r);
    }
    const cab = document.createElement('div');
    cab.className = 'plista__cab';
    cab.innerHTML = '<span>#</span><span>Cliente</span><span>Entrega</span><span>Estado</span><span class="plista__der">Total</span><span></span>';
    frag.appendChild(cab);
    visibles.forEach((v) => frag.appendChild(fila(v)));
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

  function textoEntrega(v, est) {
    if (est === 'entregado') {
      return { clase: 'hecho', texto: v.estadoFecha ? `Entregado ${fechaCorta(v.estadoFecha)}` : 'Entregado' };
    }
    if (!v.fechaEntrega) return { clase: 'futuro', texto: '—' };
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const dia = new Date(v.fechaEntrega); dia.setHours(0, 0, 0, 0);
    const dias = Math.round((dia.getTime() - hoy.getTime()) / 864e5);
    const h = v.entregaConHora ? ' · ' + hora(v.fechaEntrega) : '';
    if (dias < 0) return { clase: 'atrasado', texto: `⚠️ Atrasado ${-dias} ${dias === -1 ? 'día' : 'días'}` };
    if (dias === 0) return { clase: 'hoy', texto: `Hoy${h}` };
    if (dias === 1) return { clase: 'futuro', texto: `Mañana${h}` };
    return { clase: 'futuro', texto: `${fechaCorta(v.fechaEntrega)}${h}` };
  }

  function fila(v) {
    const est = estadoDe(v);
    const info = ESTADOS[indiceEstado(est)];
    const lineas = detalles.get(v.id) || [];
    const urgente = est !== 'entregado' && lineas.some((l) => /urgente/i.test(l.nota || ''));
    const ent = textoEntrega(v, est);
    const nom = nombreCliente(v);
    const tel = telefonoDe(v);
    const abierto = abiertos.has(v.id);

    const el = document.createElement('div');
    el.className = `plista__item plista__item--${est}` + (abierto ? ' abierto' : '') + (urgente ? ' plista__item--urgente' : '');
    el.innerHTML = `
      <button type="button" class="plista__fila" aria-expanded="${abierto}">
        <span class="plista__num">#${v.numeroRecibo}</span>
        <span class="plista__cliente"><strong>${nom ? esc(nom) : 'Cliente de mostrador'}</strong>${tel ? `<small>${esc(tel)}</small>` : ''}</span>
        <span class="plista__entrega plista__entrega--${ent.clase}">${v.esDomicilio ? '🛵 ' : ''}${ent.texto}${urgente ? ' · ⚡' : ''}</span>
        <span class="plista__estado"><span class="pill-estado pill-estado--${est}">${info.emoji} ${info.nombre}</span></span>
        <span class="plista__total plista__der">${dinero(v.total)}${v.porCobrar === 1 ? '<small class="plista__debe">⏳ Por cobrar</small>' : ''}</span>
        <span class="plista__chev" aria-hidden="true">›</span>
      </button>`;
    el.querySelector('.plista__fila').addEventListener('click', () => {
      if (abiertos.has(v.id)) abiertos.delete(v.id); else abiertos.add(v.id);
      const nuevo = fila(v);
      el.replaceWith(nuevo);
    });
    if (abierto) el.appendChild(detalle(v, est, info, lineas, nom, tel));
    return el;
  }

  function detalle(v, est, info, lineas, nom, tel) {
    const i = indiceEstado(est);
    const d = document.createElement('div');
    d.className = 'plista__det';
    const items = lineas.map((l) => `<li><span>${l.cantidad} × ${esc(l.nombreProducto)}${l.nota ? ` <em>(${esc(l.nota)})</em>` : ''}</span><span>${dinero(l.subtotal != null ? l.subtotal : (l.precioUnitario + (l.extra || 0)) * l.cantidad)}</span></li>`).join('');
    const recibio = nombreUsuario(v.recibidoPorId != null ? v.recibidoPorId : v.usuarioId, v.recibidoPor);
    const cobro = v.porCobrar === 1 ? '' : nombreUsuario(v.cobradoPorId, v.cobradoPor);
    const entrego = nombreUsuario(v.entregadoPorId, v.entregadoPor);
    const registro = [
      `📥 Recibido ${fechaCorta(v.fechaPedido || v.fecha)} ${hora(v.fechaPedido || v.fecha)}${recibio ? ' por ' + esc(recibio) : ''}`,
      cobro ? `💵 Cobrado${v.fechaPago ? ' ' + fechaCorta(v.fechaPago) : ''} por ${esc(cobro)}` : '',
      entrego ? `🎉 Entregado por ${esc(entrego)}` : '',
    ].filter(Boolean).join('<br>');
    d.innerHTML = `
      <ul class="plista__lineas">${items || '<li>Sin detalle</li>'}</ul>
      ${v.esDomicilio && v.clienteDireccion ? `<p class="plista__dir">📍 ${esc(v.clienteDireccion)}${v.notasEntrega ? ` · ${esc(v.notasEntrega)}` : ''}</p>` : ''}
      <p class="plista__registro">${registro}</p>
      <div class="plista__acciones">
        <div class="plista__acciones-izq">
          ${est === 'entregado' ? '' : `<button type="button" class="boton boton-secundario plista__wa">💬 ${v.esDomicilio ? 'Avisar que ya está lista' : 'Avisar que ya puede venir'}</button>`}
          ${tel ? `<a class="boton boton-secundario plista__icono" href="tel:+${Recibo.telefonoLimpio(tel)}" aria-label="Llamar" title="Llamar">📞</a>` : ''}
          <button type="button" class="boton boton-secundario plista__icono plista__comp" title="Ver o imprimir comprobante" aria-label="Comprobante">🧾</button>
          ${est === 'listo' ? `<button type="button" class="boton boton-secundario plista__icono plista__atras" title="Volver a En proceso" aria-label="Volver a En proceso">↩</button>` : ''}
        </div>
        <div class="plista__acciones-der"></div>
      </div>`;
    const der = d.querySelector('.plista__acciones-der');
    // Entregado pero sin pagar ("entregar sin cobrar"): aquí se cobra después.
    const soloCobrar = !info.accion && v.porCobrar === 1;
    if (info.accion || soloCobrar) {
      const sig = document.createElement('button');
      sig.type = 'button';
      sig.className = 'boton boton-primario pedido__siguiente';
      sig.textContent = soloCobrar ? '💵 Cobrar' : v.porCobrar === 1 ? '💵 Cobrar y entregar' : `${info.accion} →`;
      sig.addEventListener('click', () => (v.porCobrar === 1 ? cobrar(v, nom, !soloCobrar) : cambiar(v, 'entregado')));
      der.appendChild(sig);
    }
    const wa = d.querySelector('.plista__wa');
    if (wa) wa.addEventListener('click', () => {
      // Avisar = el pedido ya está listo para recoger: se marca solo.
      const marcarListo = (aviso) => { if (est !== 'listo') cambiar(v, 'listo', aviso); else if (aviso) toast(aviso); };
      if (!Recibo.telefonoLimpio(tel)) {
        marcarListo('📵 Este cliente no tiene número de teléfono. El pedido quedó en Listo.');
        return;
      }
      window.open(Recibo.enlaceWhatsApp(tel, Recibo.mensaje(datosDe(v), 'listo')), '_blank', 'noopener');
      marcarListo();
    });
    d.querySelector('.plista__comp').addEventListener('click', () => Recibo.abrir(datosDe(v), { tipo: v.porCobrar === 1 ? 'recoger' : 'venta' }));
    const atras = d.querySelector('.plista__atras');
    if (atras) atras.addEventListener('click', () => cambiar(v, 'lavando'));
    return d;
  }

  function datosDe(v) {
    return {
      ...v,
      cajero: v.porCobrar === 1 ? nombreUsuario(v.recibidoPorId, v.recibidoPor) : nombreUsuario(v.cobradoPorId, v.cobradoPor),
      clienteNombre: nombreCliente(v) || '',
      clienteTelefono: telefonoDe(v),
      lineas: (detalles.get(v.id) || []).map((d) => ({ nombre: d.nombreProducto, precio: d.precioUnitario, cantidad: d.cantidad, extra: d.extra || 0, nota: d.nota || '' })),
      ...negocio,
    };
  }

  function anotar(v, estado, quien) {
    v.historial = Array.isArray(v.historial) ? v.historial : [];
    v.historial.push({ estado, fecha: Date.now(), usuarioId: quien ? quien.id : null, nombre: quien ? quien.nombre : '' });
  }

  async function marcarEntregado(v, quien) {
    v.estado = 'entregado';
    v.estadoFecha = Date.now();
    v.entregadoPorId = quien.id;
    v.entregadoPor = quien.nombre;
    anotar(v, 'entregado', quien);
    await DB.actualizar(DB.STORES.VENTAS, v);
  }

  // Cobrar un pedido "paga después". Si se está entregando, tras cobrar (o
  // "entregar sin cobrar") el pedido pasa a Entregado.
  async function cobrar(v, nombre, alEntregar) {
    if (enProceso.has(v.id)) return;
    enProceso.add(v.id);
    try {
      const r = await CobroPendiente.abrir(v, { permitirSinCobrar: alEntregar, cliente: nombre });
      if (!r) return;
      if (alEntregar) {
        // Quien cobró es quien entrega; sin cobrar queda la persona con sesión.
        const quien = r === 'cobrado' ? { id: v.cobradoPorId, nombre: v.cobradoPor } : { id: sesion.id, nombre: sesion.nombre };
        await marcarEntregado(v, quien);
        toast(r === 'cobrado' ? `🎉 Pedido #${v.numeroRecibo}: cobrado y entregado` : `🎉 Pedido #${v.numeroRecibo}: entregado (queda por cobrar)`);
      } else {
        toast(`💵 Pedido #${v.numeroRecibo}: cobrado`);
      }
      await pintar();
      if (r === 'cobrado') Recibo.abrir(datosDe(v), { tipo: 'venta' });
    } finally {
      enProceso.delete(v.id);
    }
  }

  async function cambiar(v, nuevo, aviso) {
    if (enProceso.has(v.id)) return;
    enProceso.add(v.id);
    try {
      if (nuevo === 'entregado') {
        if (!Auth.puede(sesion, 'cobrar')) { toast('Tu cuenta no puede entregar pedidos.'); return; }
        await marcarEntregado(v, { id: sesion.id, nombre: sesion.nombre });
        abiertos.delete(v.id);
      } else {
        v.estado = nuevo;
        v.estadoFecha = Date.now();
        anotar(v, nuevo, { id: sesion.id, nombre: sesion.nombre });
        await DB.actualizar(DB.STORES.VENTAS, v);
      }
      const e = ESTADOS[indiceEstado(nuevo)];
      toast(aviso || `${e.emoji} Pedido #${v.numeroRecibo}: ${e.nombre}`);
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
