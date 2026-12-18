/**
 * venta.js — Pantalla de punto de venta (pages/venta.html).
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

  const avisoCajaCerradaEl = document.getElementById('aviso-caja-cerrada');
  const ventaLayoutEl = document.getElementById('venta-layout');

  // ---------- Candado de caja: no se puede vender sin una caja abierta ----------
  // Nota: 'cerrada' es booleano y los índices de IndexedDB no aceptan
  // booleanos como clave de búsqueda (DataError) — se filtra en memoria.
  const cajasRecientes = await DB.ultimosPorIndice(DB.STORES.CAJAS, 'fechaApertura', 5);
  const cajasAbiertas = cajasRecientes.filter((c) => !c.cerrada);
  const cajaActiva = cajasAbiertas.length
    ? cajasAbiertas.sort((a, b) => b.fechaApertura - a.fechaApertura)[0]
    : null;

  if (!cajaActiva) {
    avisoCajaCerradaEl.classList.remove('oculto');
    ventaLayoutEl.classList.add('oculto');
    return;
  }

  const buscadorVentaEl = document.getElementById('buscador-venta');
  const categoriasEl = document.getElementById('venta-categorias');
  const grillaEl = document.getElementById('venta-grilla');
  const estadoVacioProductosEl = document.getElementById('venta-estado-vacio');

  const carritoListaEl = document.getElementById('carrito-lista');
  const carritoVacioEl = document.getElementById('carrito-vacio');
  const carritoTotalMontoEl = document.getElementById('carrito-total-monto');
  const ventaErrorEl = document.getElementById('venta-error');
  const botonConfirmarEl = document.getElementById('boton-confirmar-venta');

  const chipsPago = Array.from(document.querySelectorAll('.chip-pago'));
  const campoEfectivoRecibidoWrap = document.getElementById('campo-efectivo-recibido');
  const efectivoRecibidoEl = document.getElementById('efectivo-recibido');
  const resultadoVueltoEl = document.getElementById('resultado-vuelto');

  const fondoRecibo = document.getElementById('fondo-recibo');
  const reciboContenidoEl = document.getElementById('recibo-contenido');
  const reciboCanvas = document.getElementById('recibo-canvas');
  const botonCompartirRecibo = document.getElementById('boton-compartir-recibo');
  const botonImprimirDirecto = document.getElementById('boton-imprimir-directo');
  const botonNuevaVenta = document.getElementById('boton-nueva-venta');
  const enlaceDescargaRecibo = document.getElementById('enlace-descarga-recibo');
  let ultimaVentaParaRecibo = null;

  let productos = [];
  let categoriaActiva = 'Todos';
  let carrito = []; // { lineaId, productoId, nombre, precio, cantidad, extra, nota }
  let siguienteLineaId = 1;
  let metodoPago = null;
  let telefonoNegocio = '';
  let direccionNegocio = '';

  async function cargarAjustes() {
    try {
      const ajustes = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
      telefonoNegocio = ajustes && ajustes.telefonoNegocio ? ajustes.telefonoNegocio : '';
      direccionNegocio = ajustes && ajustes.direccionNegocio ? ajustes.direccionNegocio : '';
    } catch (err) {
      telefonoNegocio = '';
      direccionNegocio = '';
    }
  }
  let ultimoReciboBlob = null;
  let clientes = [];

  // ---------- Entrega: mostrador o domicilio ----------
  const chipsEntrega = Array.from(document.querySelectorAll('.chip-entrega'));
  const domicilioCamposEl = document.getElementById('domicilio-campos');
  const domicilioNombreEl = document.getElementById('domicilio-nombre');
  const domicilioTelefonoEl = document.getElementById('domicilio-telefono');
  const domicilioDireccionEl = document.getElementById('domicilio-direccion');
  const domicilioCostoEnvioEl = document.getElementById('domicilio-costo-envio');
  const domicilioTelefonoAlternoEl = document.getElementById('domicilio-telefono-alterno');
  const domicilioNotasEl = document.getElementById('domicilio-notas');
  const domicilioExtrasManualEl = document.getElementById('domicilio-extras-manual');
  const pedidosYaCamposEl = document.getElementById('pedidosya-campos');
  const pedidosYaNombreEl = document.getElementById('pedidosya-nombre');
  const contenedorMetodoPagoEl = document.querySelector('.metodo-pago');
  let esDomicilio = false;
  let esPedidosYa = false;

  // ---------- Cliente opcional ----------
  const ventaClienteSelectEl = document.getElementById('venta-cliente-select');
  const domicilioCamposClienteManualEl = document.getElementById('domicilio-campos-cliente-manual');
  const domicilioClienteInfoEl = document.getElementById('domicilio-cliente-info');
  const domicilioClienteInfoNombreEl = document.getElementById('domicilio-cliente-info-nombre');

  async function cargarClientes() {
    try {
      clientes = await DB.obtenerTodos(DB.STORES.CLIENTES);
      clientes.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
    } catch (err) {
      clientes = [];
    }
    const listaClientesEl = document.getElementById('lista-clientes');
    listaClientesEl.innerHTML = '';
    clientes.forEach((c) => {
      const o = document.createElement('option');
      o.value = c.nombre;
      if (c.telefono) o.label = c.telefono;
      listaClientesEl.appendChild(o);
    });
    ventaClienteSelectEl.innerHTML = '<option value="">— Sin cliente —</option>';
    clientes.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.id);
      // El teléfono ayuda a distinguir clientes con el mismo nombre.
      opt.textContent = c.telefono ? `${c.nombre} · ${c.telefono}` : c.nombre;
      ventaClienteSelectEl.appendChild(opt);
    });
  }

  const ventaClienteTelefonoEl = document.getElementById('venta-cliente-telefono');

  // Un solo campo de nombre: si coincide con un cliente guardado se enlaza a
  // él (y se trae su teléfono); si no, se usa solo como nombre de esta venta.
  const nombreRapidoEl = document.getElementById('venta-nombre-rapido');
  const telRapidoEl = document.getElementById('venta-cliente-tel');
  nombreRapidoEl.addEventListener('input', () => {
    const q = normalizarTexto(nombreRapidoEl.value.trim());
    const coincidencias = q ? clientes.filter((c) => normalizarTexto(c.nombre || '') === q) : [];
    // Si hay dos con el mismo nombre se elige el del teléfono escrito (o el primero).
    const tel = telRapidoEl.value.replace(/\D/g, '');
    const cliente = coincidencias.find((c) => tel && (c.telefono || '').replace(/\D/g, '') === tel) || coincidencias[0] || null;
    ventaClienteSelectEl.value = cliente ? String(cliente.id) : '';
    ventaClienteSelectEl.dispatchEvent(new Event('change'));
    if (cliente && cliente.telefono && !telRapidoEl.value.trim()) telRapidoEl.value = cliente.telefono;
  });

  // Entrega: ¿para cuándo?
  let diasEntrega = 1;
  document.querySelectorAll('.chip-dia').forEach((chip) => {
    chip.addEventListener('click', () => {
      diasEntrega = parseInt(chip.dataset.dias, 10);
      document.querySelectorAll('.chip-dia').forEach((c) => c.classList.toggle('activo', c === chip));
    });
  });
  function fechaEntregaElegida() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + diasEntrega);
    return d.getTime();
  }
  function textoDiaEntrega(ms) {
    return new Date(ms).toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function actualizarTelefonoClienteSeleccionado() {
    const cliente = obtenerClienteSeleccionado();
    if (cliente && cliente.telefono) {
      ventaClienteTelefonoEl.textContent = `📞 ${cliente.telefono}`;
      ventaClienteTelefonoEl.classList.remove('oculto');
    } else {
      ventaClienteTelefonoEl.textContent = '';
      ventaClienteTelefonoEl.classList.add('oculto');
    }
  }

  // ---------- Modal rápido: nuevo cliente desde Vender ----------
  const fondoNuevoClienteEl = document.getElementById('fondo-nuevo-cliente');
  const nuevoClienteNombreEl = document.getElementById('nuevo-cliente-nombre');
  const nuevoClienteTelefonoEl = document.getElementById('nuevo-cliente-telefono');
  const nuevoClienteDireccionEl = document.getElementById('nuevo-cliente-direccion');
  const errorNuevoClienteEl = document.getElementById('error-nuevo-cliente');
  const botonNuevoClienteRapidoEl = document.getElementById('boton-nuevo-cliente-rapido');
  const botonCancelarNuevoClienteEl = document.getElementById('boton-cancelar-nuevo-cliente');
  const botonGuardarNuevoClienteEl = document.getElementById('boton-guardar-nuevo-cliente');

  botonNuevoClienteRapidoEl.addEventListener('click', () => {
    nuevoClienteNombreEl.value = '';
    nuevoClienteTelefonoEl.value = '';
    nuevoClienteDireccionEl.value = '';
    errorNuevoClienteEl.classList.remove('visible');
    fondoNuevoClienteEl.classList.remove('oculto');
    nuevoClienteNombreEl.focus();
  });

  botonCancelarNuevoClienteEl.addEventListener('click', () => {
    fondoNuevoClienteEl.classList.add('oculto');
  });

  document.getElementById('boton-cerrar-nuevo-cliente-x').addEventListener('click', () => {
    fondoNuevoClienteEl.classList.add('oculto');
  });

  fondoNuevoClienteEl.addEventListener('click', (e) => {
    if (e.target === fondoNuevoClienteEl) fondoNuevoClienteEl.classList.add('oculto');
  });

  botonGuardarNuevoClienteEl.addEventListener('click', async () => {
    const nombre = nuevoClienteNombreEl.value.trim();
    const telefono = nuevoClienteTelefonoEl.value.trim();
    const direccion = nuevoClienteDireccionEl.value.trim();

    if (!nombre || !telefono) {
      errorNuevoClienteEl.textContent = 'Ingresa al menos nombre y teléfono.';
      errorNuevoClienteEl.classList.add('visible');
      return;
    }

    if (botonGuardarNuevoClienteEl.disabled) return;
    botonGuardarNuevoClienteEl.disabled = true;

    try {
      const nuevoId = await DB.agregar(DB.STORES.CLIENTES, {
        nombre,
        telefono,
        telefonoAlterno: '',
        direccion,
        notas: '',
        creadoEn: Date.now(),
      });

      await cargarClientes();
      ventaClienteSelectEl.value = String(nuevoId);
      ventaClienteSelectEl.dispatchEvent(new Event('change'));
      fondoNuevoClienteEl.classList.add('oculto');
    } catch (err) {
      errorNuevoClienteEl.textContent = 'No se pudo guardar el cliente.';
      errorNuevoClienteEl.classList.add('visible');
    } finally {
      botonGuardarNuevoClienteEl.disabled = false;
    }
  });

  function obtenerClienteSeleccionado() {
    const idSeleccionado = ventaClienteSelectEl.value ? parseInt(ventaClienteSelectEl.value, 10) : null;
    if (!idSeleccionado) return null;
    return clientes.find((c) => c.id === idSeleccionado) || null;
  }

  // Con un cliente ya elegido no tiene sentido volver a pedirle nombre,
  // teléfono y dirección a mano: esos datos se toman del cliente y solo se
  // muestran los campos que de verdad varían venta a venta (envío, teléfono
  // alterno, nota de esa entrega en particular).
  function actualizarCamposDomicilioSegunCliente() {
    const cliente = obtenerClienteSeleccionado();

    if (cliente && esDomicilio) {
      domicilioNombreEl.value = cliente.nombre || '';
      domicilioTelefonoEl.value = cliente.telefono || '';
      domicilioDireccionEl.value = cliente.direccion || '';

      // Si al cliente le falta teléfono o dirección (el teléfono ya es
      // opcional), se muestran los campos para completarlos en esta venta.
      const datosCompletos = !!(cliente.telefono && cliente.direccion);
      domicilioCamposClienteManualEl.classList.toggle('oculto', datosCompletos);
      domicilioClienteInfoNombreEl.textContent = cliente.nombre;
      domicilioClienteInfoEl.classList.toggle('oculto', !datosCompletos);
    } else {
      domicilioCamposClienteManualEl.classList.remove('oculto');
      domicilioClienteInfoEl.classList.add('oculto');
    }

    // Con cliente elegido, teléfono alterno y referencias salen de su ficha
    // en Clientes (sin pedirlos de nuevo en cada venta).
    domicilioExtrasManualEl.classList.toggle('oculto', !!(cliente && esDomicilio));
  }

  ventaClienteSelectEl.addEventListener('change', () => {
    actualizarTelefonoClienteSeleccionado();
    actualizarCamposDomicilioSegunCliente();
    const cliente = obtenerClienteSeleccionado();
    if (esPedidosYa && cliente) pedidosYaNombreEl.value = cliente.nombre || '';
  });

  chipsEntrega.forEach((chip) => {
    chip.addEventListener('click', () => {
      esDomicilio = chip.dataset.tipo === 'domicilio';
      esPedidosYa = chip.dataset.tipo === 'pedidosya';
      chipsEntrega.forEach((c) => c.classList.toggle('activo', c === chip));
      domicilioCamposEl.classList.toggle('oculto', !esDomicilio);
      pedidosYaCamposEl.classList.toggle('oculto', !esPedidosYa);
      actualizarCamposDomicilioSegunCliente();
      aplicarModoPedidosYa();
      renderizarCarrito();
      ocultarError();
    });
  });

  // Pedidos Ya se cobra a su propia cuenta: no se elige efectivo/tarjeta/
  // depósito, y en caja y reportes va aparte.
  function aplicarModoPedidosYa() {
    if (esPedidosYa) {
      metodoPago = 'pedidosya';
      chipsPago.forEach((c) => c.classList.remove('activo'));
      contenedorMetodoPagoEl.classList.add('oculto');
      campoEfectivoRecibidoWrap.classList.add('oculto');
      efectivoRecibidoEl.value = '';
      resultadoVueltoEl.classList.add('oculto');
      actualizarCamposDePagoElectronico();
      const cliente = obtenerClienteSeleccionado();
      if (cliente && !pedidosYaNombreEl.value) pedidosYaNombreEl.value = cliente.nombre || '';
    } else {
      contenedorMetodoPagoEl.classList.remove('oculto');
      if (metodoPago === 'pedidosya') metodoPago = null;
    }
  }

  function obtenerCostoEnvio() {
    const valor = parseFloat(domicilioCostoEnvioEl.value);
    return isNaN(valor) || valor < 0 ? 0 : valor;
  }

  domicilioCostoEnvioEl.addEventListener('input', () => renderizarCarrito());

  // ---------- Formato ----------

  function formatearMoneda(monto) {
    return 'Q ' + monto.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // Quita acentos para que buscar "bionico" también encuentre "Biónico".
  function normalizarTexto(texto) {
    return texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  }

  function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto;
    return div.innerHTML;
  }

  // ---------- Carga de productos ----------

  async function cargarProductos() {
    await Inicial.actualizarCatalogo();
    const todos = await DB.obtenerTodos(DB.STORES.PRODUCTOS);
    productos = todos.filter((p) => p.activo !== false);
    // En "Todos" se agrupan por categoría (en el orden del menú) y luego por nombre.
    const posicion = (p) => {
      const i = ORDEN_MENU.indexOf((p.categoria || '').trim());
      return i === -1 ? 99 : i;
    };
    productos.sort((a, b) => posicion(a) - posicion(b) || a.id - b.id);
    renderizarCategorias();
    renderizarGrilla();
  }

  // ---------- Servicios: cada prenda tiene precio de lavado y de secado ----------
  const SERVICIOS = [
    { clave: 'ambos', nombre: 'Lavado y secado', corto: 'Lavar y secar', emoji: '✨' },
    { clave: 'lavado', nombre: 'Lavado', corto: 'Lavar', emoji: '💧' },
    { clave: 'secado', nombre: 'Secado', corto: 'Secar', emoji: '🌬️' },
  ];
  function precioLavado(p) { return Number(p.precio) || 0; }
  function precioSecado(p) { return p.precioSecado == null || p.precioSecado === '' ? precioLavado(p) : Number(p.precioSecado) || 0; }
  // Ropa que se cobra por docena: se puede vender docena, media docena o por pieza.
  const PRESENTACIONES = [
    { clave: 'docena', nombre: 'Docena', corto: 'Docena' },
    { clave: 'media', nombre: 'Media docena', corto: '½ docena' },
    { clave: 'pieza', nombre: 'Por pieza', corto: 'Pieza' },
  ];
  const presentacionTarjeta = new Map(); // productoId -> clave elegida en la tarjeta
  function presentacionDe(p) { return p.porDocena ? presentacionTarjeta.get(p.id) || 'docena' : 'docena'; }
  function redondear(n) { return Math.round(n * 100) / 100; }
  function precioPieza(p, servicio) {
    const lav = p.precioPieza == null || p.precioPieza === '' ? redondear(precioLavado(p) / 6) : Number(p.precioPieza) || 0;
    if (servicio === 'lavado') return lav;
    const sec = p.precioPiezaSecado == null || p.precioPiezaSecado === '' ? (p.precioPieza == null || p.precioPieza === '' ? redondear(precioSecado(p) / 6) : lav) : Number(p.precioPiezaSecado) || 0;
    return servicio === 'secado' ? sec : lav + sec;
  }
  function precioServicio(p, clave, pres = 'docena') {
    const base = clave === 'lavado' ? precioLavado(p) : clave === 'secado' ? precioSecado(p) : precioLavado(p) + precioSecado(p);
    if (!p.porDocena || pres === 'docena') return base;
    if (pres === 'media') return redondear(base / 2);
    return precioPieza(p, clave);
  }
  function presentacionPorClave(clave) { return PRESENTACIONES.find((x) => x.clave === clave) || PRESENTACIONES[0]; }
  function servicioPorClave(clave) { return SERVICIOS.find((s) => s.clave === clave) || SERVICIOS[0]; }

  // ---------- Menú: categorías con color, emoji y opciones del armador ----------
  // Cada categoría conocida define qué se puede elegir al armar el producto.
  // tipo 'uno' = se elige una opción (la primera viene marcada); 'varios' =
  // toppings que se suman. El precio de lo elegido se guarda como "extra" por
  // unidad y la descripción como "nota" de la línea, así recibo, ticket de
  // cocina y reportes siguen funcionando igual que antes.
  const NOTAS_LAVANDERIA = ['Con suavizante', 'Manchas', 'Delicado', 'Urgente · para hoy'];
  const MENU = {
    'Ropa': { emoji: '👕', color: 0, grupos: [], notas: NOTAS_LAVANDERIA },
    'Ropa de cama': { emoji: '🛏️', color: 1, grupos: [], notas: NOTAS_LAVANDERIA },
    'Zapatos': { emoji: '👟', color: 2, grupos: [], notas: ['Con cordones', 'Suela delicada', 'Urgente · para hoy'] },
  };
  const ORDEN_MENU = Object.keys(MENU);

  function infoCategoria(cat) {
    return MENU[(cat || '').trim()] || { emoji: '🧺', color: 5, grupos: [], notas: NOTAS_LAVANDERIA };
  }

  function renderizarCategorias() {
    const categoriasSet = new Set();
    productos.forEach((p) => {
      if (p.categoria && p.categoria.trim()) categoriasSet.add(p.categoria.trim());
    });
    const ordenar = (a, b) => {
      const ia = ORDEN_MENU.indexOf(a);
      const ib = ORDEN_MENU.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return a.localeCompare(b);
    };
    // Prendas sin grupo: en "Otros" (nunca quedan escondidas).
    const hayOtros = productos.some((p) => !(p.categoria && p.categoria.trim()));
    const categorias = ['Todos', ...Array.from(categoriasSet).sort(ordenar), ...(hayOtros ? ['Otros'] : [])];
    if (!categorias.includes(categoriaActiva)) categoriaActiva = 'Todos';

    categoriasEl.innerHTML = '';
    categorias.forEach((cat) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const info = cat === 'Todos' ? { emoji: '✨', color: 6 } : infoCategoria(cat);
      chip.className = `chip-categoria chip-categoria--${info.color}` + (cat === categoriaActiva ? ' activo' : '');
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', String(cat === categoriaActiva));
      chip.innerHTML = `<span class="chip-categoria__emoji" aria-hidden="true">${info.emoji}</span><span></span>`;
      chip.lastChild.textContent = cat;
      chip.addEventListener('click', () => {
        categoriaActiva = cat;
        renderizarCategorias();
        renderizarGrilla();
      });
      categoriasEl.appendChild(chip);
    });
  }

  buscadorVentaEl.addEventListener('input', () => renderizarGrilla());

  function renderizarGrilla() {
    const porCategoria =
      categoriaActiva === 'Todos'
        ? productos
        : categoriaActiva === 'Otros'
          ? productos.filter((p) => !(p.categoria && p.categoria.trim()))
          : productos.filter((p) => (p.categoria || '').trim() === categoriaActiva);

    const busqueda = normalizarTexto(buscadorVentaEl.value.trim());
    const visibles = busqueda
      ? porCategoria.filter((p) => normalizarTexto(p.nombre).includes(busqueda))
      : porCategoria;

    grillaEl.innerHTML = '';

    if (visibles.length === 0) {
      estadoVacioProductosEl.classList.remove('oculto');
      return;
    }
    estadoVacioProductosEl.classList.add('oculto');

    // Tarjeta limpia: nombre + precios. Un toque abre la hoja donde se
    // elige cantidad y servicio (el servicio agrega directo).
    const frag = document.createDocumentFragment();
    visibles.forEach((producto) => {
      const tarjeta = document.createElement('button');
      tarjeta.type = 'button';
      tarjeta.className = 'tarjeta-venta-producto prenda';
      tarjeta.dataset.productoId = String(producto.id);
      tarjeta.innerHTML = `
        <span class="prenda__cabeza">
          <span class="prenda__icono" aria-hidden="true">${iconoDe(producto)}</span>
          <span class="prenda__titulo">
            <span class="prenda__nombre"></span>
            ${producto.porDocena ? '<span class="prenda__unidad">por docena</span>' : ''}
          </span>
        </span>
        <span class="prenda__precios">
          <span>Lavar <b>${monedaCorta(precioLavado(producto))}</b></span>
          <span>Secar <b>${monedaCorta(precioSecado(producto))}</b></span>
        </span>
        <span class="tarjeta-venta-producto__badge oculto" aria-hidden="true"></span>`;
      tarjeta.querySelector('.prenda__nombre').textContent = producto.nombre;
      tarjeta.addEventListener('click', () => abrirArmador(producto));
      frag.appendChild(tarjeta);
    });
    grillaEl.appendChild(frag);
    actualizarBadges();
  }

  const iconoDe = (p) => Iconos.de(p);

  function monedaCorta(n) {
    const v = Number(n) || 0;
    return 'Q' + (Number.isInteger(v) ? v : v.toFixed(2));
  }

  // Las URLs de las fotos se crean una vez por producto (grilla, armador y
  // pedido las comparten) en vez de en cada render.
  const urlsFotos = new Map();
  function urlFoto(producto) {
    if (!producto || !producto.imagenBlob) return '';
    if (!urlsFotos.has(producto.id)) urlsFotos.set(producto.id, URL.createObjectURL(producto.imagenBlob));
    return urlsFotos.get(producto.id);
  }

  function actualizarBadges() {
    const porProducto = new Map();
    carrito.forEach((l) => porProducto.set(l.productoId, (porProducto.get(l.productoId) || 0) + l.cantidad));
    grillaEl.querySelectorAll('.tarjeta-venta-producto').forEach((t) => {
      const n = porProducto.get(parseInt(t.dataset.productoId, 10)) || 0;
      const badge = t.querySelector('.tarjeta-venta-producto__badge');
      badge.textContent = String(n);
      badge.classList.toggle('oculto', n === 0);
      t.classList.toggle('en-pedido', n > 0);
    });
  }

  // ---------- Carrito ----------

  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function mostrarToast(texto) {
    toastEl.textContent = texto;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 1600);
  }

  // Las líneas iguales (mismo producto, mismo extra y misma nota) se suman;
  // una línea armada distinta queda aparte.
  let lineaRecienAgregada = null;
  function agregarAlCarrito(producto, { servicio = 'ambos', presentacion = 'docena', extra = 0, nota = '', cantidad = 1 } = {}) {
    const sv = servicioPorClave(servicio);
    const pr = presentacionPorClave(presentacion);
    const nombreLinea = producto.porDocena ? `${producto.nombre} (${pr.nombre.toLowerCase()}) · ${sv.nombre}` : `${producto.nombre} · ${sv.nombre}`;
    const precioLinea = precioServicio(producto, sv.clave, pr.clave);
    const linea = carrito.find(
      (l) => l.productoId === producto.id && l.nombre === nombreLinea && (l.extra || 0) === extra && (l.nota || '') === nota
    );
    if (linea) {
      linea.cantidad += cantidad;
      lineaRecienAgregada = linea.lineaId;
    } else {
      lineaRecienAgregada = siguienteLineaId;
      carrito.push({
        lineaId: siguienteLineaId++,
        productoId: producto.id,
        nombre: nombreLinea,
        precio: precioLinea,
        cantidad,
        extra,
        nota,
      });
    }
    renderizarCarrito();
    lineaRecienAgregada = null;
    mostrarToast(`✓ ${cantidad > 1 ? cantidad + ' × ' : ''}${nombreLinea}`);
  }

  // ---------- Hoja de la prenda: cantidad, nota y servicio ----------
  // Flujo: tocar prenda → (docena/½/pieza) → tocar el servicio = agregado.
  const fondoArmadorEl = document.getElementById('fondo-armador');
  const armadorNombreEl = document.getElementById('armador-nombre');
  const armadorPresEl = document.getElementById('armador-presentaciones');
  const armadorServiciosEl = document.getElementById('armador-servicios');
  const armadorNotasRapidasEl = document.getElementById('armador-notas-rapidas');
  const armadorNotaEl = document.getElementById('armador-nota');
  const armadorNotasEl = document.getElementById('armador-notas');
  const armadorNotasResumenEl = document.getElementById('armador-notas-resumen');
  const armadorCantidadEl = document.getElementById('armador-cantidad');
  let armado = null; // { producto, info, presentacion, notas: Set, cantidad }

  function abrirArmador(producto) {
    const info = infoCategoria(producto.categoria);
    armado = { producto, info, presentacion: presentacionDe(producto), notas: new Set(), cantidad: 1 };
    armadorNombreEl.innerHTML = `<span class="hoja-prenda__icono" aria-hidden="true">${iconoDe(producto)}</span><span></span>`;
    armadorNombreEl.lastChild.textContent = producto.nombre;
    armadorNotaEl.value = '';
    armadorNotasEl.open = false;

    armadorPresEl.innerHTML = '';
    armadorPresEl.classList.toggle('oculto', !producto.porDocena);
    if (producto.porDocena) {
      PRESENTACIONES.forEach((pr) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'segmento';
        b.dataset.presentacion = pr.clave;
        b.textContent = pr.nombre;
        b.addEventListener('click', () => { armado.presentacion = pr.clave; presentacionTarjeta.set(producto.id, pr.clave); pintarArmador(); });
        armadorPresEl.appendChild(b);
      });
    }

    armadorServiciosEl.innerHTML = '';
    // Orden: lo más común primero y más grande.
    ['ambos', 'lavado', 'secado'].forEach((clave) => {
      const sv = servicioPorClave(clave);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `servicio-grande servicio-grande--${clave}`;
      b.dataset.servicio = clave;
      b.innerHTML = `<span class="servicio-grande__ico" aria-hidden="true">${sv.emoji}</span><span class="servicio-grande__txt">${clave === 'ambos' ? 'Lavar y secar' : clave === 'lavado' ? 'Solo lavar' : 'Solo secar'}</span><strong></strong>`;
      b.addEventListener('click', () => {
        if (!armado) return;
        agregarAlCarrito(armado.producto, { servicio: clave, presentacion: armado.presentacion, extra: 0, nota: notaArmada(), cantidad: armado.cantidad });
        cerrarArmador();
      });
      armadorServiciosEl.appendChild(b);
    });

    armadorNotasRapidasEl.innerHTML = '';
    info.notas.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-opcion chip-opcion--nota';
      b.textContent = n;
      b.addEventListener('click', () => {
        if (armado.notas.has(n)) armado.notas.delete(n);
        else armado.notas.add(n);
        pintarArmador();
      });
      armadorNotasRapidasEl.appendChild(b);
    });

    pintarArmador();
    fondoArmadorEl.classList.remove('oculto');
  }

  function notaArmada() {
    const libre = armadorNotaEl.value.trim();
    return [...armado.info.notas.filter((n) => armado.notas.has(n)), ...(libre ? [libre] : [])].join(', ');
  }

  function pintarArmador() {
    armadorPresEl.querySelectorAll('.segmento').forEach((b) => {
      const activo = b.dataset.presentacion === armado.presentacion;
      b.classList.toggle('activo', activo);
      b.setAttribute('aria-pressed', String(activo));
    });
    armadorServiciosEl.querySelectorAll('.servicio-grande').forEach((b) => {
      b.querySelector('strong').textContent = formatearMoneda(precioServicio(armado.producto, b.dataset.servicio, armado.presentacion) * armado.cantidad);
    });
    armadorNotasRapidasEl.querySelectorAll('.chip-opcion').forEach((b) => {
      const activo = armado.notas.has(b.textContent);
      b.classList.toggle('activo', activo);
      b.setAttribute('aria-pressed', String(activo));
    });
    const nota = notaArmada();
    armadorNotasResumenEl.textContent = nota ? `📝 ${nota}` : '📝 Agregar nota (opcional)';
    armadorCantidadEl.textContent = String(armado.cantidad);
  }

  function cerrarArmador() {
    fondoArmadorEl.classList.add('oculto');
    armado = null;
  }

  document.getElementById('armador-menos').addEventListener('click', () => {
    if (armado && armado.cantidad > 1) armado.cantidad -= 1;
    if (armado) pintarArmador();
  });
  document.getElementById('armador-mas').addEventListener('click', () => {
    if (armado) armado.cantidad += 1;
    if (armado) pintarArmador();
  });
  armadorNotaEl.addEventListener('input', () => armado && pintarArmador());
  document.getElementById('boton-cerrar-armador').addEventListener('click', cerrarArmador);
  fondoArmadorEl.addEventListener('click', (e) => {
    if (e.target === fondoArmadorEl) cerrarArmador();
  });

  // Editor de precios rápido (js/precios-rapidos.js): al guardar, se repinta.
  document.getElementById('boton-precios').addEventListener('click', () => PreciosRapidos.abrir());
  window.addEventListener('productos-cambiaron', async (e) => {
    const nuevoId = e.detail && e.detail.nuevoId;
    await cargarProductos();
    if (!nuevoId) return;
    // Prenda recién agregada: se muestra su grupo y se resalta para encontrarla.
    const p = productos.find((x) => x.id === nuevoId);
    if (!p) return;
    buscadorVentaEl.value = '';
    categoriaActiva = (p.categoria || '').trim() || 'Otros';
    renderizarCategorias();
    renderizarGrilla();
    const tile = grillaEl.querySelector(`[data-producto-id="${nuevoId}"]`);
    if (tile) { tile.classList.add('prenda--nueva'); tile.scrollIntoView({ block: 'center' }); }
  });

  // ---------- Modal de extra/nota por línea ----------
  const fondoExtraLineaEl = document.getElementById('fondo-extra-linea');
  const extraLineaTituloEl = document.getElementById('extra-linea-titulo');
  const extraLineaMontoEl = document.getElementById('extra-linea-monto');
  const extraLineaNotaEl = document.getElementById('extra-linea-nota');
  const botonGuardarExtraLineaEl = document.getElementById('boton-guardar-extra-linea');
  const botonCancelarExtraLineaEl = document.getElementById('boton-cancelar-extra-linea');
  let lineaIdEditandoExtra = null;
  const campoExtraUnidadesEl = document.getElementById('campo-extra-unidades');
  const extraLineaUnidadesEl = document.getElementById('extra-linea-unidades');
  const extraLineaUnidadesAyudaEl = document.getElementById('extra-linea-unidades-ayuda');

  function abrirModalExtra(linea) {
    lineaIdEditandoExtra = linea.lineaId;
    extraLineaTituloEl.textContent = `Ajustar: ${linea.nombre}`;
    extraLineaMontoEl.value = linea.extra ? String(linea.extra) : '';
    extraLineaNotaEl.value = linea.nota || '';

    // Con más de una unidad se puede aplicar el extra solo a algunas
    // (ej. de 2 bionicos, uno con topping y otro normal).
    if (linea.cantidad > 1) {
      campoExtraUnidadesEl.classList.remove('oculto');
      extraLineaUnidadesEl.max = String(linea.cantidad);
      extraLineaUnidadesEl.value = String(linea.cantidad);
      extraLineaUnidadesAyudaEl.textContent =
        `Hay ${linea.cantidad} unidades. Las que no elijas quedan como están.`;
    } else {
      campoExtraUnidadesEl.classList.add('oculto');
    }
    fondoExtraLineaEl.classList.remove('oculto');
  }

  function cerrarModalExtra() {
    fondoExtraLineaEl.classList.add('oculto');
    lineaIdEditandoExtra = null;
  }

  botonCancelarExtraLineaEl.addEventListener('click', cerrarModalExtra);
  document.getElementById('boton-cerrar-extra-linea-x').addEventListener('click', cerrarModalExtra);
  fondoExtraLineaEl.addEventListener('click', (e) => {
    if (e.target === fondoExtraLineaEl) cerrarModalExtra();
  });

  // Une líneas "normales" (sin extra ni nota) del mismo producto.
  function fusionarLineasNormales() {
    const resultado = [];
    carrito.forEach((linea) => {
      const esNormal = !(linea.extra > 0) && !linea.nota;
      const destino = esNormal
        ? resultado.find((l) => l.productoId === linea.productoId && l.nombre === linea.nombre && !(l.extra > 0) && !l.nota)
        : null;
      if (destino) destino.cantidad += linea.cantidad;
      else resultado.push(linea);
    });
    carrito = resultado;
  }

  botonGuardarExtraLineaEl.addEventListener('click', () => {
    if (lineaIdEditandoExtra == null) return;
    const indice = carrito.findIndex((l) => l.lineaId === lineaIdEditandoExtra);
    if (indice === -1) return;
    const linea = carrito[indice];

    const valorExtra = parseFloat(extraLineaMontoEl.value);
    const extra = isNaN(valorExtra) || valorExtra < 0 ? 0 : valorExtra;
    const nota = extraLineaNotaEl.value.trim();

    let unidades = linea.cantidad;
    if (linea.cantidad > 1) {
      const pedidas = parseInt(extraLineaUnidadesEl.value, 10);
      if (!isNaN(pedidas)) unidades = Math.min(Math.max(pedidas, 1), linea.cantidad);
    }

    if (unidades < linea.cantidad) {
      // Solo algunas unidades llevan el extra: se separan en otra línea.
      if (extra > 0 || nota) {
        linea.cantidad -= unidades;
        carrito.splice(indice + 1, 0, {
          lineaId: siguienteLineaId++,
          productoId: linea.productoId,
          nombre: linea.nombre,
          precio: linea.precio,
          cantidad: unidades,
          extra,
          nota,
        });
      }
    } else {
      linea.extra = extra;
      linea.nota = nota;
    }

    fusionarLineasNormales();
    cerrarModalExtra();
    renderizarCarrito();
  });

  function cambiarCantidad(lineaId, delta) {
    const linea = carrito.find((l) => l.lineaId === lineaId);
    if (!linea) return;
    linea.cantidad += delta;
    if (linea.cantidad <= 0) {
      carrito = carrito.filter((l) => l.lineaId !== lineaId);
    }
    renderizarCarrito();
  }

  function eliminarLinea(lineaId) {
    carrito = carrito.filter((l) => l.lineaId !== lineaId);
    renderizarCarrito();
  }

  function calcularSubtotalProductos() {
    return carrito.reduce((acc, l) => acc + (l.precio + (l.extra || 0)) * l.cantidad, 0);
  }

  function calcularTotal() {
    const envio = esDomicilio ? obtenerCostoEnvio() : 0;
    return calcularSubtotalProductos() + envio;
  }

  function renderizarCarrito() {
    carritoListaEl.innerHTML = '';

    if (carrito.length === 0) {
      carritoVacioEl.classList.remove('oculto');
    } else {
      carritoVacioEl.classList.add('oculto');

      carrito.forEach((linea) => {
        const extra = linea.extra || 0;
        const subtotal = (linea.precio + extra) * linea.cantidad;
        const extraHtml = extra > 0
          ? `<span class="carrito-linea__extra">+ ${formatearMoneda(extra)} c/u en extras</span>`
          : '';
        const notaHtml = linea.nota
          ? `<span class="carrito-linea__nota">${escaparHtml(linea.nota)}</span>`
          : '';
        const producto = productos.find((p) => p.id === linea.productoId);
        const url = urlFoto(producto);
        const fila = document.createElement('div');
        fila.className = 'carrito-linea' + (linea.lineaId === lineaRecienAgregada ? ' carrito-linea--nueva' : '');
        fila.innerHTML = `
          ${url ? `<img class="carrito-linea__foto" src="${url}" alt="" />` : `<span class="carrito-linea__foto carrito-linea__foto--vacia" aria-hidden="true">${Iconos.de(producto)}</span>`}
          <div class="carrito-linea__info">
            <span class="carrito-linea__nombre">${escaparHtml(linea.nombre)}</span>
            <span class="carrito-linea__precio">${formatearMoneda(linea.precio)} c/u</span>
            ${extraHtml}
            ${notaHtml}
          </div>
          <div class="carrito-linea__stepper">
            <button type="button" class="boton-stepper" data-accion="restar" aria-label="Uno menos">−</button>
            <span class="carrito-linea__cantidad">${linea.cantidad}</span>
            <button type="button" class="boton-stepper" data-accion="sumar" aria-label="Uno más">+</button>
            <button type="button" class="boton-icono carrito-linea__extra-boton" title="Cargo extra / nota" aria-label="Cargo extra o nota">✏️</button>
          </div>
          <span class="carrito-linea__subtotal">${formatearMoneda(subtotal)}</span>
          <button type="button" class="boton-icono boton-icono--eliminar carrito-linea__eliminar" title="Eliminar" aria-label="Quitar del pedido">🗑️</button>
        `;

        fila.querySelector('[data-accion="restar"]').addEventListener('click', () =>
          cambiarCantidad(linea.lineaId, -1)
        );
        fila.querySelector('[data-accion="sumar"]').addEventListener('click', () =>
          cambiarCantidad(linea.lineaId, 1)
        );
        fila.querySelector('.carrito-linea__eliminar').addEventListener('click', () =>
          eliminarLinea(linea.lineaId)
        );
        fila.querySelector('.carrito-linea__extra-boton').addEventListener('click', () =>
          abrirModalExtra(linea)
        );

        carritoListaEl.appendChild(fila);
      });
    }

    carritoTotalMontoEl.textContent = formatearMoneda(calcularTotal());
    actualizarBadges();
    // Pedido siempre visible + ventana de cobro (nuevo diseño).
    const unidades = carrito.reduce((a, l) => a + l.cantidad, 0);
    document.getElementById('cobro-total-monto').textContent = formatearMoneda(calcularTotal());
    document.getElementById('carrito-conteo').textContent = String(unidades);
    document.getElementById('carrito-resumen').textContent = unidades ? formatearMoneda(calcularTotal()) : 'Vacío';
    document.getElementById('boton-cobrar').disabled = carrito.length === 0;
    document.getElementById('boton-vaciar-pedido').disabled = carrito.length === 0;
    document.getElementById('boton-cobrar').textContent = carrito.length ? `Cobrar ${formatearMoneda(calcularTotal())}` : 'Cobrar';
    if (metodoPago === 'efectivo') actualizarVuelto();
    ocultarError();
  }

  function limpiarCamposDomicilio() {
    domicilioNombreEl.value = '';
    domicilioTelefonoEl.value = '';
    domicilioDireccionEl.value = '';
    domicilioCostoEnvioEl.value = '';
    domicilioTelefonoAlternoEl.value = '';
    domicilioNotasEl.value = '';
    esDomicilio = false;
    esPedidosYa = false;
    pedidosYaNombreEl.value = '';
    chipsEntrega.forEach((c) => c.classList.toggle('activo', c.dataset.tipo === 'mostrador'));
    domicilioCamposEl.classList.add('oculto');
    pedidosYaCamposEl.classList.add('oculto');
    contenedorMetodoPagoEl.classList.remove('oculto');
    ventaClienteSelectEl.value = '';
    actualizarCamposDomicilioSegunCliente();
  }

  // ---------- Método de pago ----------

  chipsPago.forEach((chip) => {
    chip.addEventListener('click', () => {
      metodoPago = chip.dataset.metodo;
      chipsPago.forEach((c) => c.classList.toggle('activo', c === chip));
      ocultarError();

      if (metodoPago === 'efectivo') {
        campoEfectivoRecibidoWrap.classList.remove('oculto');
        actualizarVuelto();
      } else {
        campoEfectivoRecibidoWrap.classList.add('oculto');
        efectivoRecibidoEl.value = '';
        resultadoVueltoEl.classList.add('oculto');
      }

      actualizarCamposDePagoElectronico();
      document.getElementById('aviso-pago-despues').classList.toggle('oculto', metodoPago !== 'pendiente');
    });
  });

  // ---------- Banco / cuenta / transacción (tarjeta y depósito) ----------

  const campoBancoPagoEl = document.getElementById('campo-banco-pago');
  const bancoSelectEl = document.getElementById('venta-banco-select');
  const botonNuevoBancoEl = document.getElementById('boton-nuevo-banco');
  const campoCuentaClienteEl = document.getElementById('campo-cuenta-cliente');
  const cuentaClienteEl = document.getElementById('venta-cuenta-cliente');
  const campoNumeroTransaccionEl = document.getElementById('campo-numero-transaccion');
  const numeroTransaccionEl = document.getElementById('venta-numero-transaccion');
  let bancos = [];

  async function cargarBancos(idASeleccionar) {
    try {
      bancos = await DB.obtenerTodos(DB.STORES.BANCOS);
      bancos.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
    } catch (err) {
      bancos = [];
    }
    bancoSelectEl.innerHTML = '<option value="">— Sin especificar —</option>';
    bancos.forEach((b) => {
      const opt = document.createElement('option');
      opt.value = String(b.id);
      opt.textContent = b.nombre;
      bancoSelectEl.appendChild(opt);
    });
    if (idASeleccionar != null) bancoSelectEl.value = String(idASeleccionar);
  }

  function actualizarCamposDePagoElectronico() {
    const esTarjeta = metodoPago === 'tarjeta';
    const esDeposito = metodoPago === 'deposito';
    campoBancoPagoEl.classList.toggle('oculto', !(esTarjeta || esDeposito));
    campoNumeroTransaccionEl.classList.toggle('oculto', !esTarjeta);
    campoCuentaClienteEl.classList.toggle('oculto', !esDeposito);
    if (!esTarjeta) numeroTransaccionEl.value = '';
    if (!esDeposito) cuentaClienteEl.value = '';
    if (!esTarjeta && !esDeposito) bancoSelectEl.value = '';
  }

  botonNuevoBancoEl.addEventListener('click', async () => {
    const nombreIngresado = window.prompt('Nombre del banco:');
    const nombre = nombreIngresado ? nombreIngresado.trim() : '';
    if (!nombre) return;

    const existente = bancos.find((b) => (b.nombre || '').toLowerCase() === nombre.toLowerCase());
    if (existente) {
      bancoSelectEl.value = String(existente.id);
      return;
    }

    try {
      const nuevoId = await DB.agregar(DB.STORES.BANCOS, { nombre });
      await cargarBancos(nuevoId);
    } catch (err) {
      mostrarError('No se pudo guardar el banco.');
    }
  });

  function datosPagoParaGuardar() {
    if (metodoPago !== 'tarjeta' && metodoPago !== 'deposito') return {};
    const bancoId = bancoSelectEl.value ? parseInt(bancoSelectEl.value, 10) : null;
    const banco = bancos.find((b) => b.id === bancoId);
    const datos = { bancoId, bancoNombre: banco ? banco.nombre : '' };
    if (metodoPago === 'deposito') datos.numeroCuenta = cuentaClienteEl.value.trim();
    if (metodoPago === 'tarjeta') datos.numeroTransaccion = numeroTransaccionEl.value.trim();
    return datos;
  }

  function actualizarVuelto() {
    const recibido = parseFloat(efectivoRecibidoEl.value);
    if (isNaN(recibido)) {
      resultadoVueltoEl.classList.add('oculto');
      return;
    }
    const total = calcularTotal();
    const vuelto = recibido - total;

    resultadoVueltoEl.classList.remove('oculto');
    if (vuelto < 0) {
      resultadoVueltoEl.textContent = `Falta ${formatearMoneda(Math.abs(vuelto))}`;
      resultadoVueltoEl.classList.add('resultado-vuelto--falta');
      resultadoVueltoEl.classList.remove('resultado-vuelto--ok');
    } else {
      resultadoVueltoEl.textContent = `Vuelto: ${formatearMoneda(vuelto)}`;
      resultadoVueltoEl.classList.add('resultado-vuelto--ok');
      resultadoVueltoEl.classList.remove('resultado-vuelto--falta');
    }
  }

  efectivoRecibidoEl.addEventListener('input', actualizarVuelto);

  document.querySelectorAll('.chip-billete').forEach((chip) => {
    chip.addEventListener('click', () => {
      const monto = chip.dataset.monto === 'exacto' ? calcularTotal() : parseFloat(chip.dataset.monto);
      efectivoRecibidoEl.value = String(Math.round(monto * 100) / 100);
      actualizarVuelto();
      ocultarError();
    });
  });

  function etiquetaMetodoPago(metodo) {
    switch (metodo) {
      case 'efectivo':
        return 'Efectivo';
      case 'tarjeta':
        return 'Tarjeta';
      case 'deposito':
        return 'Depósito';
      case 'pedidosya':
        return 'Pedidos Ya';
      case 'pendiente':
        return 'POR COBRAR (paga al recoger)';
      default:
        return '';
    }
  }

  function mostrarError(mensaje) {
    ventaErrorEl.textContent = mensaje;
    ventaErrorEl.classList.add('visible');
  }

  function ocultarError() {
    ventaErrorEl.classList.remove('visible');
  }

  // ---------- Confirmar venta ----------

  botonConfirmarEl.addEventListener('click', async () => {
    if (carrito.length === 0) {
      mostrarError('Agrega al menos un producto al carrito.');
      return;
    }
    if (!metodoPago) {
      mostrarError('Selecciona un método de pago.');
      return;
    }

    if (metodoPago === 'efectivo') {
      const recibido = parseFloat(efectivoRecibidoEl.value);
      if (isNaN(recibido)) {
        mostrarError('Escribe con cuánto paga el cliente (o toca "Exacto").');
        efectivoRecibidoEl.focus();
        return;
      }
      if (recibido < calcularTotal() - 0.005) {
        mostrarError(`Lo que paga el cliente no alcanza: faltan ${formatearMoneda(calcularTotal() - recibido)}.`);
        efectivoRecibidoEl.focus();
        return;
      }
    }

    const clienteSeleccionado = obtenerClienteSeleccionado();
    const nombrePedidosYa = pedidosYaNombreEl.value.trim() || (clienteSeleccionado ? clienteSeleccionado.nombre : '');
    if (esPedidosYa && !nombrePedidosYa) {
      mostrarError('Para Pedidos Ya, escribe el nombre del cliente.');
      pedidosYaNombreEl.focus();
      return;
    }

    const nombreCliente = domicilioNombreEl.value.trim();
    const telefonoCliente = domicilioTelefonoEl.value.trim();
    const direccionCliente = domicilioDireccionEl.value.trim();
    // Con cliente elegido, el teléfono alterno y las referencias salen de su
    // ficha en Clientes; sin cliente, de los campos manuales.
    const telefonoAlterno = clienteSeleccionado
      ? (clienteSeleccionado.telefonoAlterno || '')
      : domicilioTelefonoAlternoEl.value.trim();
    const notasEntrega = clienteSeleccionado
      ? (clienteSeleccionado.notas || '')
      : domicilioNotasEl.value.trim();
    const nombreRapido = (document.getElementById('venta-nombre-rapido').value || '').trim();
    const clienteId = ventaClienteSelectEl.value ? parseInt(ventaClienteSelectEl.value, 10) : null;
    const telefonoRapido = (telRapidoEl.value || '').trim() || (clienteSeleccionado && !esDomicilio ? clienteSeleccionado.telefono || '' : '');
    if (metodoPago === 'pendiente') {
      const quien = esDomicilio ? nombreCliente : (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido);
      if (!quien) {
        mostrarError('Para dejarlo por cobrar escribe el nombre del cliente (así sabes a quién cobrarle).');
        (esDomicilio ? domicilioNombreEl : nombreRapidoEl).focus();
        return;
      }
    }

    // El botón se bloquea ya mismo (antes de pedir el código) para que un
    // doble toque no registre la venta dos veces.
    botonConfirmarEl.disabled = true;

    // Quién vende: con códigos de vendedor se pregunta; si no hay ninguno se usa
    // la persona con sesión iniciada (ver Pin.pedir).
    const vendedor = await Pin.pedir('Confirmar venta');
    if (!vendedor) {
      botonConfirmarEl.disabled = false;
      return;
    }

    try {
      // Siguiente recibo = mayor número guardado + 1, leído del índice
      // (tiempo constante aunque haya decenas de miles de ventas).
      const ultimoRecibo = await DB.ultimaClaveDeIndice(DB.STORES.VENTAS, 'numeroRecibo');
      const numeroRecibo = (ultimoRecibo || 0) + 1;

      const costoEnvio = esDomicilio ? obtenerCostoEnvio() : 0;
      const total = calcularTotal();
      const fecha = Date.now();
      const fechaEntrega = fechaEntregaElegida();

      // Cliente con nombre y teléfono que aún no está guardado: se guarda solo,
      // para que la próxima vez se autocomplete y se le pueda avisar.
      let clienteIdFinal = clienteId;
      if (!esDomicilio && !esPedidosYa && !clienteIdFinal && nombreRapido && telefonoRapido) {
        clienteIdFinal = await DB.agregar(DB.STORES.CLIENTES, { nombre: nombreRapido, telefono: telefonoRapido, telefonoAlterno: '', direccion: '', notas: '', creadoEn: Date.now() });
      }

      const ventaId = await DB.agregar(DB.STORES.VENTAS, {
        numeroRecibo,
        fecha,
        fechaPedido: fecha,
        fechaEntrega,
        ...(metodoPago === 'pendiente' ? { porCobrar: 1 } : {}),
        usuarioId: vendedor.id,
        metodoPago,
        total,
        cajaId: cajaActiva.id,
        ...datosPagoParaGuardar(),
        estado: 'recibido',
        estadoFecha: fecha,
        esDomicilio,
        esPedidosYa,
        tipoEntrega: esPedidosYa ? 'pedidosya' : esDomicilio ? 'domicilio' : 'local',
        costoEnvio,
        clienteId: clienteIdFinal,
        clienteNombre: esDomicilio ? nombreCliente : esPedidosYa ? nombrePedidosYa : (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido),
        clienteTelefono: esDomicilio ? telefonoCliente : telefonoRapido,
        clienteDireccion: esDomicilio ? direccionCliente : '',
        telefonoAlterno: esDomicilio ? telefonoAlterno : '',
        notasEntrega: esDomicilio ? notasEntrega : '',
      });

      for (const linea of carrito) {
        const extra = linea.extra || 0;
        await DB.agregar(DB.STORES.DETALLE_VENTA, {
          ventaId,
          productoId: linea.productoId,
          nombreProducto: linea.nombre,
          precioUnitario: linea.precio,
          cantidad: linea.cantidad,
          extra,
          nota: linea.nota || '',
          subtotal: (linea.precio + extra) * linea.cantidad,
        });
      }

      mostrarRecibo({
        numeroRecibo,
        fecha,
        cajero: vendedor.nombre,
        metodoPago,
        lineas: carrito.slice(),
        subtotal: calcularSubtotalProductos(),
        costoEnvio,
        total,
        esDomicilio,
        esPedidosYa,
        fechaEntrega,
        telefonoNegocio,
        direccionNegocio,
        clienteNombre: esPedidosYa ? nombrePedidosYa : (nombreCliente || (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido)),
        clienteTelefono: telefonoCliente,
        clienteDireccion: direccionCliente,
        telefonoAlterno,
        notasEntrega,
      });

      carrito = [];
      metodoPago = null;
      chipsPago.forEach((c) => c.classList.remove('activo'));
      campoEfectivoRecibidoWrap.classList.add('oculto');
      efectivoRecibidoEl.value = '';
      resultadoVueltoEl.classList.add('oculto');
      actualizarCamposDePagoElectronico();
      limpiarCamposDomicilio();
      nombreRapidoEl.value = '';
      telRapidoEl.value = '';
      ventaClienteSelectEl.value = '';
      diasEntrega = 1;
      document.querySelectorAll('.chip-dia').forEach((c) => c.classList.toggle('activo', c.dataset.dias === '1'));
      document.getElementById('aviso-pago-despues').classList.add('oculto');
      if (clienteIdFinal && clienteIdFinal !== clienteId) await cargarClientes();
      renderizarCarrito();
    } catch (err) {
      mostrarError('No se pudo registrar la venta. Intenta de nuevo.');
    } finally {
      botonConfirmarEl.disabled = false;
    }
  });

  // ---------- Recibo ----------

  function mostrarRecibo(venta) {
    ultimaVentaParaRecibo = venta;
    const fechaTexto = new Date(venta.fecha).toLocaleString('es-GT', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    let filasHtml = '';
    venta.lineas.forEach((linea) => {
      const extra = linea.extra || 0;
      const subtotal = (linea.precio + extra) * linea.cantidad;
      const nombreConExtra = extra > 0
        ? `${escaparHtml(linea.nombre)} (+${formatearMoneda(extra)} extra c/u)`
        : escaparHtml(linea.nombre);
      const notaHtml = linea.nota
        ? `<div class="recibo-linea-nota"><em>${escaparHtml(linea.nota)}</em></div>`
        : '';
      filasHtml += `
        <div class="recibo-linea">
          <span>${linea.cantidad} × ${nombreConExtra}</span>
          <span>${formatearMoneda(subtotal)}</span>
        </div>
        ${notaHtml}
      `;
    });

    const envioHtml =
      venta.esDomicilio && venta.costoEnvio > 0
        ? `<div class="recibo-linea"><span>Envío a domicilio</span><span>${formatearMoneda(venta.costoEnvio)}</span></div>`
        : '';

    const domicilioHtml = venta.esDomicilio
      ? `
        <div class="recibo-domicilio">
          <strong>🛵 Entrega a domicilio</strong>
          ${venta.clienteNombre ? `<div>${escaparHtml(venta.clienteNombre)}</div>` : ''}
          ${venta.clienteTelefono ? `<div>${escaparHtml(venta.clienteTelefono)}</div>` : ''}
          ${venta.clienteDireccion ? `<div>${escaparHtml(venta.clienteDireccion)}</div>` : ''}
          ${venta.telefonoAlterno ? `<div>Tel. alterno: ${escaparHtml(venta.telefonoAlterno)}</div>` : ''}
          ${venta.notasEntrega ? `<div><em>${escaparHtml(venta.notasEntrega)}</em></div>` : ''}
        </div>
      `
      : '';

    reciboContenidoEl.innerHTML = `
      <h3 class="recibo-titulo">Lavandería Nueva Era</h3>
      ${venta.direccionNegocio ? `<p class="recibo-meta">${escaparHtml(venta.direccionNegocio)}</p>` : ''}
      ${venta.telefonoNegocio ? `<p class="recibo-meta">Tel: ${escaparHtml(venta.telefonoNegocio)}</p>` : ''}
      <p class="recibo-meta">${fechaTexto}</p>
      <p class="recibo-meta">Recibo #${venta.numeroRecibo}</p>
      <p class="recibo-meta">Atendió: ${escaparHtml(venta.cajero)}</p>
      <hr class="recibo-separador" />
      <div class="recibo-lineas">${filasHtml}</div>
      ${envioHtml}
      <hr class="recibo-separador" />
      <div class="recibo-total">
        <span>Total</span>
        <span>${formatearMoneda(venta.total)}</span>
      </div>
      <p class="recibo-metodo${venta.metodoPago === 'pendiente' ? ' recibo-por-cobrar' : ''}">${venta.metodoPago === 'pendiente' ? '⏳ ' : ''}Método de pago: ${etiquetaMetodoPago(venta.metodoPago)}</p>
      ${venta.fechaEntrega ? `<p class="recibo-metodo recibo-entrega">📅 Recoger: <strong>${escaparHtml(textoDiaEntrega(venta.fechaEntrega))}</strong></p>` : ''}
      ${domicilioHtml}
      ${!venta.esDomicilio && !venta.esPedidosYa && venta.clienteNombre ? `<div class="recibo-domicilio"><strong>👤 Cliente:</strong> ${escaparHtml(venta.clienteNombre)}</div>` : ''}
      ${venta.esPedidosYa ? `<div class="recibo-domicilio"><strong>🛍️ Pedidos Ya</strong><div>Cliente: ${escaparHtml(venta.clienteNombre || '')}</div></div>` : ''}
      <p class="recibo-gracias">¡Gracias por su compra!</p>
    `;

    dibujarReciboCanvas(venta);

    fondoRecibo.classList.remove('oculto');
  }

  function dibujarReciboCanvas(venta) {
    const ancho = 384;
    const margenX = 24;
    const alturaLinea = 24;
    const alturaNota = 16;
    const tieneEnvio = venta.esDomicilio && venta.costoEnvio > 0;
    let lineasDomicilio = venta.esDomicilio ? 3 : 0; // título + teléfono + dirección
    if (venta.esDomicilio && venta.telefonoAlterno) lineasDomicilio += 1;
    if (venta.esDomicilio && venta.notasEntrega) lineasDomicilio += 1;
    let alturaFija = 220; // encabezado + separadores + total + pie
    if (tieneEnvio) alturaFija += alturaLinea;
    if (venta.esDomicilio) alturaFija += lineasDomicilio * 18 + 20;
    if (venta.telefonoNegocio) alturaFija += 20;
    const lineasDireccionNegocio = venta.direccionNegocio ? ImpresoraBLE.partirTexto(venta.direccionNegocio, 44) : [];
    alturaFija += lineasDireccionNegocio.length * 20;
    if (venta.esPedidosYa) alturaFija += 44;
    const nombreMostrador = !venta.esDomicilio && !venta.esPedidosYa && venta.clienteNombre ? venta.clienteNombre : '';
    if (nombreMostrador) alturaFija += 30;
    if (venta.fechaEntrega) alturaFija += 26;
    const cantidadNotas = venta.lineas.filter((l) => l.nota).length;
    // Margen extra al final: sin esto, el corte automático de la impresora
    // cae encima del último texto en vez de dejarlo completo antes de cortar.
    const margenInferior = 70;
    const alto = alturaFija + venta.lineas.length * alturaLinea + cantidadNotas * alturaNota + margenInferior;

    // Se dibuja a 1.5x y se escala el contexto (no las coordenadas de abajo)
    // para que la imagen final tenga ~576px de ancho — la resolución
    // estándar de impresoras térmicas de 80mm a 203dpi — y se vea nítida
    // al imprimirse, en vez de pixelada.
    const escalaImpresion = 1.5;
    reciboCanvas.width = ancho * escalaImpresion;
    reciboCanvas.height = alto * escalaImpresion;

    const ctx = reciboCanvas.getContext('2d');
    ctx.scale(escalaImpresion, escalaImpresion);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'top';

    let y = 20;

    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Lavandería Nueva Era', ancho / 2, y);
    y += 30;

    ctx.font = '13px sans-serif';
    for (const lineaDireccion of lineasDireccionNegocio) {
      ctx.fillText(lineaDireccion, ancho / 2, y);
      y += 20;
    }

    if (venta.telefonoNegocio) {
      ctx.fillText(`Tel: ${venta.telefonoNegocio}`, ancho / 2, y);
      y += 20;
    }

    const fechaTexto = new Date(venta.fecha).toLocaleString('es-GT', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    ctx.font = '13px sans-serif';
    ctx.fillText(fechaTexto, ancho / 2, y);
    y += 20;
    ctx.fillText(`Recibo #${venta.numeroRecibo}`, ancho / 2, y);
    y += 20;
    ctx.fillText(`Atendió: ${venta.cajero}`, ancho / 2, y);
    y += 20;

    ctx.textAlign = 'left';
    ctx.strokeStyle = '#cccccc';
    ctx.beginPath();
    ctx.moveTo(margenX, y);
    ctx.lineTo(ancho - margenX, y);
    ctx.stroke();
    y += 14;

    ctx.font = '13px sans-serif';
    venta.lineas.forEach((linea) => {
      const extra = linea.extra || 0;
      const subtotal = (linea.precio + extra) * linea.cantidad;
      const precioTexto = extra > 0
        ? `${formatearMoneda(linea.precio)} +${formatearMoneda(extra)} extra`
        : formatearMoneda(linea.precio);
      const textoIzq = `${linea.cantidad} x ${linea.nombre} (${precioTexto})`;
      const textoDer = formatearMoneda(subtotal);
      ctx.textAlign = 'left';
      ctx.font = '13px sans-serif';
      ctx.fillText(recortarTexto(ctx, textoIzq, ancho - margenX * 2 - 70), margenX, y);
      ctx.textAlign = 'right';
      ctx.fillText(textoDer, ancho - margenX, y);
      y += alturaLinea;
      if (linea.nota) {
        ctx.textAlign = 'left';
        ctx.font = 'italic 11px sans-serif';
        ctx.fillText(recortarTexto(ctx, linea.nota, ancho - margenX * 2), margenX, y);
        y += alturaNota;
      }
    });

    if (tieneEnvio) {
      ctx.textAlign = 'left';
      ctx.fillText('Envío a domicilio', margenX, y);
      ctx.textAlign = 'right';
      ctx.fillText(formatearMoneda(venta.costoEnvio), ancho - margenX, y);
      y += alturaLinea;
    }

    ctx.textAlign = 'left';
    ctx.beginPath();
    ctx.moveTo(margenX, y);
    ctx.lineTo(ancho - margenX, y);
    ctx.stroke();
    y += 16;

    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Total', margenX, y);
    ctx.textAlign = 'right';
    ctx.fillText(formatearMoneda(venta.total), ancho - margenX, y);
    y += 30;

    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Método de pago: ${etiquetaMetodoPago(venta.metodoPago)}`, ancho / 2, y);
    y += 24;

    if (venta.fechaEntrega) {
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(recortarTexto(ctx, `Recoger: ${textoDiaEntrega(venta.fechaEntrega)}`, ancho - margenX * 2), ancho / 2, y);
      ctx.font = '13px sans-serif';
      y += 26;
    }

    if (nombreMostrador) {
      ctx.textAlign = 'left';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(recortarTexto(ctx, `Cliente: ${nombreMostrador}`, ancho - margenX * 2), margenX, y);
      y += 30;
    }

    if (venta.esPedidosYa) {
      ctx.textAlign = 'left';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('🛍️ Pedidos Ya', margenX, y);
      y += 18;
      ctx.font = '13px sans-serif';
      ctx.fillText(recortarTexto(ctx, `Cliente: ${venta.clienteNombre || ''}`, ancho - margenX * 2), margenX, y);
      y += 26;
    }

    if (venta.esDomicilio) {
      ctx.textAlign = 'left';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('🛵 Entrega a domicilio', margenX, y);
      y += 18;
      ctx.font = '13px sans-serif';
      if (venta.clienteNombre) {
        ctx.fillText(venta.clienteNombre, margenX, y);
        y += 18;
      }
      if (venta.clienteTelefono) {
        ctx.fillText(venta.clienteTelefono, margenX, y);
        y += 18;
      }
      if (venta.clienteDireccion) {
        ctx.fillText(recortarTexto(ctx, venta.clienteDireccion, ancho - margenX * 2), margenX, y);
        y += 18;
      }
      if (venta.telefonoAlterno) {
        ctx.fillText(`Tel. alterno: ${venta.telefonoAlterno}`, margenX, y);
        y += 18;
      }
      if (venta.notasEntrega) {
        ctx.font = 'italic 13px sans-serif';
        ctx.fillText(recortarTexto(ctx, venta.notasEntrega, ancho - margenX * 2), margenX, y);
        y += 18;
      }
      y += 2;
    }

    ctx.font = 'italic 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('¡Gracias por su compra!', ancho / 2, y);

    // Las impresoras térmicas solo imprimen blanco o negro puro (sin grises).
    // Sin este paso, el suavizado (antialiasing) del texto queda en tonos
    // grises que la app de impresión convierte de forma inconsistente,
    // resultando en un ticket borroso o "pixelado". Aquí se convierte cada
    // píxel a blanco o negro puro antes de compartir la imagen.
    binarizarCanvas(reciboCanvas);
  }

  function binarizarCanvas(canvas) {
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const imagenDatos = ctx.getImageData(0, 0, width, height);
    const datos = imagenDatos.data;
    const umbral = 180;
    for (let i = 0; i < datos.length; i += 4) {
      const luminancia = 0.299 * datos[i] + 0.587 * datos[i + 1] + 0.114 * datos[i + 2];
      const valor = luminancia < umbral ? 0 : 255;
      datos[i] = valor;
      datos[i + 1] = valor;
      datos[i + 2] = valor;
    }
    ctx.putImageData(imagenDatos, 0, 0);
  }

  function recortarTexto(ctx, texto, maxAncho) {
    if (ctx.measureText(texto).width <= maxAncho) return texto;
    let recortado = texto;
    while (recortado.length > 0 && ctx.measureText(recortado + '…').width > maxAncho) {
      recortado = recortado.slice(0, -1);
    }
    return recortado + '…';
  }

  // Imprime directo por Bluetooth (Web Bluetooth): solo funciona en Bluefy.
  botonImprimirDirecto.addEventListener('click', async () => {
    if (!ultimaVentaParaRecibo) return;
    if (!ImpresoraBLE.disponible()) {
      window.alert('Este navegador no permite imprimir. Abre la app en Bluefy para imprimir el recibo.');
      return;
    }
    try {
      await ImpresoraBLE.imprimir(ultimaVentaParaRecibo);
    } catch (error) {
      if (error.name === 'NotFoundError') return; // el usuario canceló la selección
      window.alert(`No se pudo imprimir: ${error.message}`);
    }
  });

  botonCompartirRecibo.addEventListener('click', async () => {
    enlaceDescargaRecibo.classList.add('oculto');

    reciboCanvas.toBlob(async (blob) => {
      if (!blob) return;
      ultimoReciboBlob = blob;

      const archivo = new File([blob], `recibo-${Date.now()}.png`, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [archivo] }) && navigator.share) {
        try {
          await navigator.share({ files: [archivo], title: 'Recibo Lavandería Nueva Era' });
          return;
        } catch (err) {
          // el usuario canceló o falló; caemos al método alternativo
        }
      }

      const dataUrl = reciboCanvas.toDataURL('image/png');
      enlaceDescargaRecibo.href = dataUrl;
      enlaceDescargaRecibo.download = `recibo-${Date.now()}.png`;
      enlaceDescargaRecibo.classList.remove('oculto');
    }, 'image/png');
  });

  botonNuevaVenta.addEventListener('click', () => {
    fondoRecibo.classList.add('oculto');
    enlaceDescargaRecibo.classList.add('oculto');
    reciboContenidoEl.innerHTML = '';
  });

  document.getElementById('boton-cerrar-recibo-x').addEventListener('click', () => {
    botonNuevaVenta.click();
  });

  fondoRecibo.addEventListener('click', (e) => {
    if (e.target === fondoRecibo) {
      fondoRecibo.classList.add('oculto');
    }
  });

  const fondoCobroEl = document.getElementById('fondo-cobro');
  document.getElementById('boton-cobrar').addEventListener('click', () => {
    if (carrito.length) fondoCobroEl.classList.remove('oculto');
  });
  document.getElementById('boton-cerrar-cobro').addEventListener('click', () => fondoCobroEl.classList.add('oculto'));
  document.getElementById('boton-vaciar-pedido').addEventListener('click', () => {
    carrito = [];
    renderizarCarrito();
  });
  document.getElementById('carrito-toggle').addEventListener('click', (e) => {
    const abierto = document.getElementById('venta-carrito').classList.toggle('abierto');
    e.currentTarget.setAttribute('aria-expanded', String(abierto));
  });
  // Al aparecer el recibo, la venta ya quedó guardada: se cierra el cobro.
  new MutationObserver(() => {
    if (!fondoRecibo.classList.contains('oculto')) fondoCobroEl.classList.add('oculto');
  }).observe(fondoRecibo, { attributes: true, attributeFilter: ['class'] });

  await cargarProductos();
  await cargarClientes();
  await cargarBancos();
  await cargarAjustes();
  renderizarCarrito();
});

// Con "A domicilio" se piden los datos completos en su propio bloque: se oculta
// el nombre/teléfono rápido y se muestra el selector de cliente guardado.
document.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('.chip-entrega')) return;
  setTimeout(() => {
    const dom = document.querySelector('.chip-entrega.activo');
    const esDom = !!dom && dom.dataset.tipo === 'domicilio';
    const rapido = document.getElementById('campo-nombre-rapido');
    const guardado = document.getElementById('campo-cliente-select');
    if (rapido) rapido.classList.toggle('oculto', esDom);
    if (guardado) guardado.classList.toggle('oculto', !esDom);
  }, 0);
});
