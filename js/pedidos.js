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

  // En proceso (por índice "estado") + todo lo "por cobrar" aunque ya esté
  // entregado (índice "porCobrar") + los entregados ya cargados. Sin repetidos:
  // gana la versión recién leída de la base.
  async function cargarEnProceso() {
    const [grupos, porCobrar] = await Promise.all([
      Promise.all(ACTIVOS.map((e) => DB.obtenerPorIndice(DB.STORES.VENTAS, 'estado', e))),
      DB.obtenerPorIndice(DB.STORES.VENTAS, 'porCobrar', 1),
    ]);
    const mapa = new Map();
    [...ventas.filter((v) => estadoDe(v) === 'entregado' && v.porCobrar !== 1), ...porCobrar, ...grupos.flat()].forEach((v) => mapa.set(v.id, v));
    ventas = [...mapa.values()];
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
    try {
      const aj = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
      negocio = { telefonoNegocio: (aj && aj.telefonoNegocio) || '', direccionNegocio: (aj && aj.direccionNegocio) || '' };
    } catch (e) { /* sin ajustes: el recibo sale sin teléfono */ }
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
    const porCobrarN = ventas.filter((v) => v.porCobrar === 1).length;
    const defs = [{ clave: 'pendientes', nombre: 'En proceso', emoji: '🧺', n: pend }, ...ESTADOS.map((e) => ({ clave: e.clave, nombre: e.nombre, emoji: e.emoji, n: e.clave === 'entregado' ? null : cuenta(e.clave) })), { clave: 'porcobrar', nombre: 'Por cobrar', emoji: '⏳', n: porCobrarN }];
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
      lista = lista.filter((v) => norm(`${v.numeroRecibo} ${nombreCliente(v)} ${v.clienteTelefono || ''}`).includes(q));
      // Un número de recibo se busca directo en toda la historia, no solo en lo cargado.
      if (/^\d+$/.test(q) && !lista.some((v) => String(v.numeroRecibo) === q)) {
        const v = await DB.obtenerUnoPorIndice(DB.STORES.VENTAS, 'numeroRecibo', Number(q));
        if (v) lista.unshift(v);
      }
    }
    // En proceso: lo más antiguo primero (hay que atenderlo antes). Entregados: lo más reciente primero.
    // En proceso: primero lo que se entrega antes. Entregados: lo más reciente primero.
    const clave = (v) => v.fechaEntrega || v.fechaPedido || v.fecha;
    lista.sort((a, b) => (filtro === 'entregado' ? b.fecha - a.fecha : clave(a) - clave(b) || a.id - b.id));
    const visibles = lista.slice(0, limite);
    await cargarDetalles(visibles);
    if (turno !== pintando) return; // llegó otro repintado más nuevo

    listaEl.innerHTML = '';
    vacioEl.classList.toggle('oculto', lista.length > 0);
    const frag = document.createDocumentFragment();
    if (filtro === 'porcobrar' && lista.length) {
      const suma = lista.reduce((a, v) => a + (v.total || 0), 0);
      const r = document.createElement('div');
      r.className = 'pedidos-resumen';
      r.innerHTML = `⏳ <strong>${lista.length}</strong> ${lista.length === 1 ? 'pedido' : 'pedidos'} por cobrar · <strong>${dinero(suma)}</strong>`;
      frag.appendChild(r);
    }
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
    const entrega = textoEntrega(v, est);
    const tel = telefonoLimpio(v.clienteTelefono);
    const el = document.createElement('article');
    el.className = `pedido pedido--${est}` + (urgente && est !== 'entregado' ? ' pedido--urgente' : '');
    el.innerHTML = `
      <div class="pedido__cab">
        <span class="pedido__num">#${v.numeroRecibo}</span>
        <span class="pedido__estado">${info.emoji} ${info.nombre}</span>
      </div>
      ${v.porCobrar === 1 ? `<div class="pedido__cobrar-aviso">⏳ Por cobrar · ${dinero(v.total)}</div>` : ''}
      <div class="pedido__cliente">${nom ? '👤 ' + esc(nom) : 'Cliente de mostrador'}${v.clienteTelefono ? ` · ${esc(v.clienteTelefono)}` : ''}</div>
      <div class="pedido__meta">${hace(v.fechaPedido || v.fecha)} · ${piezas} ${piezas === 1 ? 'artículo' : 'artículos'}${urgente ? ' · ⚡ Urgente' : ''}${v.esDomicilio ? ' · 🛵 Domicilio' : ''}</div>
      ${entrega ? `<div class="pedido__entrega pedido__entrega--${entrega.clase}">${entrega.texto}</div>` : ''}
      <div class="pedido__lineas">${resumen}</div>
      <div class="pedido__pie">
        <strong>${dinero(v.total)}</strong>
        <div class="pedido__acciones"></div>
      </div>`;
    if (est !== 'entregado') {
      const c = document.createElement('div');
      c.className = 'pedido__contacto';
      const d = datosDe(v);
      const tipoMsg = est === 'listo' ? 'listo' : 'recoger';
      const wa = tel ? `<a class="boton boton-secundario boton-whatsapp-mini" target="_blank" rel="noopener" href="${Recibo.enlaceWhatsApp(v.clienteTelefono, Recibo.mensaje(d, tipoMsg))}">💬 ${est === 'listo' ? 'Avisar que está lista' : 'Enviar recordatorio'}</a><a class="boton boton-secundario pedido__llamar" href="tel:+${tel}" aria-label="Llamar" title="Llamar">📞</a>` : '';
      c.innerHTML = `${wa}<button type="button" class="boton boton-secundario pedido__comprobante" title="Ver o imprimir el comprobante" aria-label="Comprobante">🧾</button>`;
      c.querySelector('.pedido__comprobante').addEventListener('click', () => Recibo.abrir(d, { tipo: v.porCobrar === 1 ? 'recoger' : 'venta' }));
      el.querySelector('.pedido__pie').before(c);
    }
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
    if (v.porCobrar === 1 && est !== 'listo') {
      const cob = document.createElement('button');
      cob.type = 'button';
      cob.className = 'boton boton-primario pedido__cobrar';
      cob.textContent = '💵 Cobrar';
      cob.addEventListener('click', () => cobrar(v, nom, false));
      acc.appendChild(cob);
    }
    if (info.accion) {
      const sig = document.createElement('button');
      sig.type = 'button';
      sig.className = 'boton boton-primario pedido__siguiente';
      sig.textContent = `${info.accion} →`;
      // Entregar algo por cobrar: se ofrece cobrarlo en ese momento.
      sig.addEventListener('click', () => (est === 'listo' && v.porCobrar === 1 ? cobrar(v, nom, true) : cambiar(v, ESTADOS[i + 1].clave)));
      acc.appendChild(sig);
    }
    return el;
  }

  const telefonoLimpio = (t) => Recibo.telefonoLimpio(t);

  // Datos para recibo / mensajes a partir de una tarjeta (las prendas ya están cargadas).
  let negocio = { telefonoNegocio: '', direccionNegocio: '' };
  function datosDe(v) {
    return {
      ...v,
      cajero: v.cobradoPor || '',
      clienteNombre: nombreCliente(v) || '',
      lineas: (detalles.get(v.id) || []).map((d) => ({ nombre: d.nombreProducto, precio: d.precioUnitario, cantidad: d.cantidad, extra: d.extra || 0, nota: d.nota || '' })),
      ...negocio,
    };
  }

  function textoEntrega(v, est) {
    if (!v.fechaEntrega || est === 'entregado') return null;
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const dia = new Date(v.fechaEntrega); dia.setHours(0, 0, 0, 0);
    const dias = Math.round((dia.getTime() - hoy.getTime()) / 864e5);
    const hora = v.entregaConHora ? ' · ' + new Date(v.fechaEntrega).toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' }) : '';
    if (dias < 0) return { clase: 'atrasado', texto: `⚠️ Atrasado ${-dias} ${dias === -1 ? 'día' : 'días'}` };
    if (dias === 0) return { clase: 'hoy', texto: `📅 Se entrega HOY${hora}` };
    if (dias === 1) return { clase: 'futuro', texto: `📅 Se entrega mañana${hora}` };
    return { clase: 'futuro', texto: `📅 ${Recibo.textoEntrega(v.fechaEntrega, v.entregaConHora)}` };
  }

  // Cobrar un pedido "paga después". Si se está entregando, tras cobrar (o
  // elegir "entregar sin cobrar") el pedido pasa a Entregado.
  async function cobrar(v, nombre, alEntregar) {
    if (enProceso.has(v.id)) return;
    enProceso.add(v.id);
    try {
      const r = await CobroPendiente.abrir(v, { permitirSinCobrar: alEntregar, cliente: nombre });
      if (r === 'cobrado') toast(`💵 Pedido #${v.numeroRecibo}: cobrado`);
      if (r && alEntregar) {
        v.estado = 'entregado';
        v.estadoFecha = Date.now();
        await DB.actualizar(DB.STORES.VENTAS, v);
        toast(r === 'cobrado' ? `🎉 Pedido #${v.numeroRecibo}: cobrado y entregado` : `🎉 Pedido #${v.numeroRecibo}: entregado (queda por cobrar)`);
      }
      if (r) await pintar();
      // Recién pagado: ahora sí se entrega el recibo de venta.
      if (r === 'cobrado') Recibo.abrir(datosDe(v), { tipo: 'venta' });
    } finally {
      enProceso.delete(v.id);
    }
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
