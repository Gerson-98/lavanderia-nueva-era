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
  // "carmen villatoro" se guarda como "Carmen Villatoro" (solo al salir del campo).
  nombreRapidoEl.addEventListener('blur', () => {
    nombreRapidoEl.value = nombreRapidoEl.value.trim().replace(/\s+/g, ' ').replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  });
  // Buscador: al escribir nombre o teléfono salen los clientes guardados;
  // tocar uno trae su teléfono (y su dirección si es a domicilio). Si no
  // aparece, queda como cliente nuevo y se guarda al confirmar.
  const sugerenciasEl = document.getElementById('sugerencias-cliente');
  const clienteEstadoEl = document.getElementById('cliente-estado');
  const soloDigitos = (t) => String(t || '').replace(/\D/g, '');
  function elegirCliente(c) {
    nombreRapidoEl.value = c.nombre || '';
    telRapidoEl.value = c.telefono || '';
    ventaClienteSelectEl.value = String(c.id);
    ventaClienteSelectEl.dispatchEvent(new Event('change'));
    if (c.direccion && !domicilioDireccionEl.value.trim()) domicilioDireccionEl.value = c.direccion;
    cerrarSugerencias();
    pintarEstadoCliente();
  }
  // Nombre escrito a mano que ya existe (sin tocar la sugerencia): es el mismo
  // cliente, salvo que se haya puesto otro teléfono o haya varios iguales.
  function clienteEscrito() {
    const q = normalizarTexto(nombreRapidoEl.value.trim().replace(/\s+/g, ' '));
    if (!q) return null;
    const tel = soloDigitos(telRapidoEl.value);
    const iguales = clientes.filter((c) => normalizarTexto((c.nombre || '').trim()) === q);
    if (tel) return iguales.find((c) => soloDigitos(c.telefono) === tel) || (iguales.length === 1 && !soloDigitos(iguales[0].telefono) ? iguales[0] : null);
    return iguales.length === 1 ? iguales[0] : null;
  }
  // Al salir del campo: enlaza al cliente que ya existe; y si lo escrito es un
  // teléfono nuevo, lo pasa a su casilla (no se guarda un número como nombre).
  nombreRapidoEl.addEventListener('blur', () => {
    if (obtenerClienteSeleccionado()) return;
    const dig = soloDigitos(nombreRapidoEl.value);
    if (dig.length >= 7 && /^[\d\s()+-]+$/.test(nombreRapidoEl.value)) {
      const c = clientes.find((x) => soloDigitos(x.telefono) === dig);
      if (c) return elegirCliente(c);
      if (!telRapidoEl.value.trim()) telRapidoEl.value = nombreRapidoEl.value.trim();
      nombreRapidoEl.value = '';
      return pintarEstadoCliente();
    }
    const c = clienteEscrito();
    if (c) elegirCliente(c);
  });
  function cerrarSugerencias() {
    sugerenciasEl.classList.add('oculto');
    nombreRapidoEl.setAttribute('aria-expanded', 'false');
  }
  function pintarEstadoCliente() {
    const t = nombreRapidoEl.value.trim();
    const c = obtenerClienteSeleccionado();
    clienteEstadoEl.classList.toggle('oculto', !t);
    clienteEstadoEl.classList.toggle('cliente-estado--nuevo', !c);
    clienteEstadoEl.textContent = c ? '✓ Cliente guardado' : '➕ Cliente nuevo: se guardará al confirmar';
  }
  function pintarSugerencias() {
    const texto = nombreRapidoEl.value.trim();
    const q = normalizarTexto(texto);
    const dig = soloDigitos(texto);
    sugerenciasEl.innerHTML = '';
    if (!q) return cerrarSugerencias();
    const hallados = clientes.filter((c) => normalizarTexto(c.nombre || '').includes(q) || (dig.length >= 3 && soloDigitos(c.telefono).includes(dig))).slice(0, 6);
    hallados.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sugerencia-cliente';
      b.setAttribute('role', 'option');
      b.innerHTML = '<strong></strong><small></small>';
      b.querySelector('strong').textContent = c.nombre;
      b.querySelector('small').textContent = c.telefono || 'sin teléfono';
      // mousedown: se elige antes de que el campo pierda el foco.
      b.addEventListener('mousedown', (e) => { e.preventDefault(); elegirCliente(c); });
      b.addEventListener('click', () => elegirCliente(c));
      sugerenciasEl.appendChild(b);
    });
    const exacto = clientes.some((c) => normalizarTexto(c.nombre || '') === q);
    if (!exacto && !/^\d+$/.test(texto.replace(/[\s-]/g, ''))) {
      const n = document.createElement('button');
      n.type = 'button';
      n.className = 'sugerencia-cliente sugerencia-cliente--nuevo';
      n.textContent = `➕ Agregar «${texto}» como cliente nuevo`;
      const usarNuevo = () => { cerrarSugerencias(); pintarEstadoCliente(); telRapidoEl.focus(); };
      n.addEventListener('mousedown', (e) => { e.preventDefault(); usarNuevo(); });
      sugerenciasEl.appendChild(n);
    }
    const hay = sugerenciasEl.children.length > 0;
    sugerenciasEl.classList.toggle('oculto', !hay);
    nombreRapidoEl.setAttribute('aria-expanded', String(hay));
  }
  nombreRapidoEl.addEventListener('input', () => {
    // Escribir otra cosa suelta al cliente elegido (si ya no coincide).
    const c = obtenerClienteSeleccionado();
    if (c && normalizarTexto(c.nombre || '') !== normalizarTexto(nombreRapidoEl.value.trim())) {
      ventaClienteSelectEl.value = '';
      ventaClienteSelectEl.dispatchEvent(new Event('change'));
    }
    pintarSugerencias();
    pintarEstadoCliente();
  });
  nombreRapidoEl.addEventListener('focus', pintarSugerencias);
  nombreRapidoEl.addEventListener('blur', () => setTimeout(cerrarSugerencias, 150));
  nombreRapidoEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrarSugerencias();
    if (e.key === 'Enter') {
      const primero = sugerenciasEl.querySelector('.sugerencia-cliente');
      if (primero && !sugerenciasEl.classList.contains('oculto')) { e.preventDefault(); primero.dispatchEvent(new MouseEvent('mousedown', { cancelable: true })); }
    }
  });

  // Entrega: ¿para cuándo? Chips (hoy, mañana, 2 días, 3 días) o "Otro día"
  // con fecha exacta, y una hora opcional ("pasaré mañana a las 2 pm").
  let diasEntrega = 1; // 0..3, o 'otro'
  const entregaFechaEl = document.getElementById('entrega-fecha');
  const entregaHoraEl = document.getElementById('entrega-hora');
  const entregaOtroWrap = document.getElementById('entrega-otro-wrap');
  function fechaLocalISO(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  document.querySelectorAll('.chip-dia').forEach((chip) => {
    chip.addEventListener('click', () => {
      diasEntrega = chip.dataset.dias === 'otro' ? 'otro' : parseInt(chip.dataset.dias, 10);
      document.querySelectorAll('.chip-dia').forEach((c) => c.classList.toggle('activo', c === chip));
      entregaOtroWrap.classList.toggle('oculto', diasEntrega !== 'otro');
      if (diasEntrega === 'otro') {
        entregaFechaEl.min = fechaLocalISO(new Date());
        if (!entregaFechaEl.value) entregaFechaEl.value = fechaLocalISO(new Date(Date.now() + 7 * 864e5));
      }
    });
  });
  // Devuelve { ms, conHora } o null si falta la fecha.
  function fechaEntregaElegida() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    if (diasEntrega === 'otro') {
      if (!entregaFechaEl.value) return null;
      const [y, m, dia] = entregaFechaEl.value.split('-').map(Number);
      d.setFullYear(y, m - 1, dia);
    } else {
      d.setDate(d.getDate() + diasEntrega);
    }
    const conHora = !!entregaHoraEl.value;
    if (conHora) {
      const [h, min] = entregaHoraEl.value.split(':').map(Number);
      d.setHours(h, min, 0, 0);
    }
    return { ms: d.getTime(), conHora };
  }
  const chipsHora = Array.from(document.querySelectorAll('.chip-hora'));
  function marcarHora() { chipsHora.forEach((c) => c.classList.toggle('activo', c.dataset.hora === entregaHoraEl.value)); }
  chipsHora.forEach((c) => c.addEventListener('click', () => {
    entregaHoraEl.value = entregaHoraEl.value === c.dataset.hora ? '' : c.dataset.hora;
    marcarHora();
  }));
  entregaHoraEl.addEventListener('input', marcarHora);
  function reiniciarEntrega() {
    diasEntrega = 1;
    document.querySelectorAll('.chip-dia').forEach((c) => c.classList.toggle('activo', c.dataset.dias === '1'));
    entregaOtroWrap.classList.add('oculto');
    entregaFechaEl.value = '';
    entregaHoraEl.value = '';
    marcarHora();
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
    // Nombre y teléfono salen siempre del campo "Cliente"; aquí solo dirección.
    return;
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
      document.getElementById('entrega-pregunta').textContent = esDomicilio ? '📅 ¿Cuándo se la llevamos?' : '📅 ¿Cuándo pasa por su ropa?';
      const c = obtenerClienteSeleccionado();
      if (esDomicilio && c && c.direccion && !domicilioDireccionEl.value.trim()) domicilioDireccionEl.value = c.direccion;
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
  // toFixed(6) quita el ruido decimal: 1.025 * 100 da 102.49999… y se perdía un centavo.
  function redondear(n) { return Math.round(Number((n * 100).toFixed(6))) / 100; }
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
  // Costo (para calcular la ganancia). Se guarda por la misma unidad que el
  // precio; media docena = mitad y una pieza = la docena entre 12.
  function costoServicio(p, clave, pres = 'docena') {
    const lav = Number(p.costo) || 0;
    const sec = Number(p.costoSecado) || 0;
    const base = clave === 'lavado' ? lav : clave === 'secado' ? sec : lav + sec;
    if (!p.porDocena || pres === 'docena') return base;
    return redondear(base / (pres === 'media' ? 2 : 12));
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
        costo: costoServicio(producto, sv.clave, pr.clave),
        servicio: sv.clave,
        presentacion: producto.porDocena ? pr.clave : '',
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
  // Solo lo ve quien tiene el permiso "Cambiar precios y prendas".
  const botonPrecios = document.getElementById('boton-precios');
  botonPrecios.classList.toggle('oculto', !Auth.puede(sesion, 'precios'));
  botonPrecios.addEventListener('click', () => PreciosRapidos.abrir());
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
          costo: linea.costo,
          servicio: linea.servicio,
          presentacion: linea.presentacion,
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
    return redondear(calcularSubtotalProductos() + envio);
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
    // Solo billetes que alcanzan para el total (Q20 no sirve para pagar Q60).
    const totalCobro = calcularTotal();
    document.querySelectorAll('#fondo-cobro .chip-billete[data-monto]').forEach((c) => c.classList.toggle('oculto', c.dataset.monto !== 'exacto' && Number(c.dataset.monto) < totalCobro));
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
      document.getElementById('texto-confirmar').textContent = metodoPago === 'pendiente' ? '✅ Recibir pedido' : '✅ Cobrar y recibir pedido';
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
    const esDeposito = metodoPago === 'deposito' || metodoPago === 'transferencia';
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
    if (metodoPago !== 'tarjeta' && metodoPago !== 'deposito' && metodoPago !== 'transferencia') return {};
    const bancoId = bancoSelectEl.value ? parseInt(bancoSelectEl.value, 10) : null;
    const banco = bancos.find((b) => b.id === bancoId);
    const datos = { bancoId, bancoNombre: banco ? banco.nombre : '' };
    if (metodoPago === 'deposito' || metodoPago === 'transferencia') datos.numeroCuenta = cuentaClienteEl.value.trim();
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

    const clienteSeleccionado = obtenerClienteSeleccionado() || clienteEscrito();
    const nombrePedidosYa = pedidosYaNombreEl.value.trim() || (clienteSeleccionado ? clienteSeleccionado.nombre : '');
    if (esPedidosYa && !nombrePedidosYa) {
      mostrarError('Para Pedidos Ya, escribe el nombre del cliente.');
      pedidosYaNombreEl.focus();
      return;
    }

    // Un solo campo de cliente (nombre + teléfono) para tienda y domicilio.
    const nombreRapido = (nombreRapidoEl.value || '').trim();
    domicilioNombreEl.value = nombreRapido;
    domicilioTelefonoEl.value = (telRapidoEl.value || '').trim();
    const nombreCliente = domicilioNombreEl.value.trim();
    const telefonoCliente = domicilioTelefonoEl.value.trim();
    const direccionCliente = domicilioDireccionEl.value.trim();
    const telefonoAlterno = clienteSeleccionado ? (clienteSeleccionado.telefonoAlterno || '') : '';
    const notasEntrega = domicilioNotasEl.value.trim();
    if (esDomicilio && !nombreCliente) {
      mostrarError('Para llevarlo a domicilio escribe el nombre del cliente.');
      nombreRapidoEl.focus();
      return;
    }
    if (esDomicilio && !direccionCliente) {
      mostrarError('Escribe la dirección de entrega.');
      domicilioDireccionEl.focus();
      return;
    }
    const clienteId = clienteSeleccionado ? clienteSeleccionado.id : ventaClienteSelectEl.value ? parseInt(ventaClienteSelectEl.value, 10) : null;
    const entrega = fechaEntregaElegida();
    if (!entrega) {
      mostrarError('Elige la fecha en que el cliente pasará por su ropa.');
      entregaFechaEl.focus();
      return;
    }
    if (entrega.ms < new Date().setHours(0, 0, 0, 0)) {
      mostrarError('Esa fecha de entrega ya pasó. Elige hoy u otro día.');
      entregaFechaEl.focus();
      return;
    }
    const telefonoRapido = (telRapidoEl.value || '').trim() || (clienteSeleccionado && !esDomicilio ? clienteSeleccionado.telefono || '' : '');
    if (metodoPago === 'pendiente') {
      const quien = esDomicilio ? nombreCliente : (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido);
      if (!quien) {
        mostrarError('Para dejarlo por cobrar escribe el nombre del cliente (así sabes a quién cobrarle).');
        nombreRapidoEl.focus();
        return;
      }
    }

    // El botón se bloquea ya mismo (antes de pedir el código) para que un
    // doble toque no registre la venta dos veces.
    botonConfirmarEl.disabled = true;

    // Quién vende: con códigos de vendedor se pregunta; si no hay ninguno se usa
    // la persona con sesión iniciada (ver Pin.pedir).
    const vendedor = await Pin.pedir(metodoPago === 'pendiente' ? '¿Quién recibe el pedido?' : '¿Quién recibe y cobra?', 'vender');
    if (!vendedor) {
      botonConfirmarEl.disabled = false;
      return;
    }

    try {
      // La caja pudo cerrarse en otra pestaña mientras se armaba el pedido.
      const cajaAhora = await DB.obtenerPorId(DB.STORES.CAJAS, cajaActiva.id);
      if (!cajaAhora || cajaAhora.cerrada) {
        mostrarError('La caja ya se cerró. Ábrela de nuevo en Caja para recibir pedidos.');
        return;
      }

      const costoEnvio = esDomicilio ? obtenerCostoEnvio() : 0;
      const total = calcularTotal();
      const fecha = Date.now();
      const fechaEntrega = entrega.ms;
      const entregaConHora = entrega.conHora;

      // Cliente con nombre y teléfono que aún no está guardado: se guarda solo,
      // para que la próxima vez se autocomplete y se le pueda avisar.
      // Cliente escrito que no está guardado: se guarda ahí mismo. Si ya existe
      // y le faltaba teléfono o dirección, se completa su ficha.
      let clienteIdFinal = clienteId;
      if (!esPedidosYa && !clienteIdFinal && nombreRapido) {
        clienteIdFinal = await DB.agregar(DB.STORES.CLIENTES, { nombre: nombreRapido, telefono: telefonoRapido, telefonoAlterno: '', direccion: esDomicilio ? direccionCliente : '', notas: '', creadoEn: Date.now() });
      } else if (clienteSeleccionado && ((!clienteSeleccionado.telefono && telefonoRapido) || (esDomicilio && direccionCliente && direccionCliente !== clienteSeleccionado.direccion))) {
        const ficha = { ...clienteSeleccionado };
        if (!ficha.telefono && telefonoRapido) ficha.telefono = telefonoRapido;
        if (esDomicilio && direccionCliente) ficha.direccion = direccionCliente;
        await DB.actualizar(DB.STORES.CLIENTES, ficha);
      }
      const pagado = metodoPago !== 'pendiente';

      const venta = {
        fecha,
        fechaPedido: fecha,
        fechaEntrega,
        entregaConHora,
        ...(metodoPago === 'pendiente' ? { porCobrar: 1 } : {}),
        usuarioId: vendedor.id,
        recibidoPorId: vendedor.id,
        recibidoPor: vendedor.nombre,
        ...(pagado ? { cobradoPorId: vendedor.id, cobradoPor: vendedor.nombre, fechaPago: fecha } : {}),
        historial: [{ estado: 'lavando', fecha, usuarioId: vendedor.id, nombre: vendedor.nombre }],
        metodoPago,
        total,
        cajaId: cajaActiva.id,
        ...datosPagoParaGuardar(),
        estado: 'lavando',
        estadoFecha: fecha,
        esDomicilio,
        esPedidosYa,
        tipoEntrega: esPedidosYa ? 'pedidosya' : esDomicilio ? 'domicilio' : 'local',
        costoEnvio,
        clienteId: clienteIdFinal,
        clienteNombre: esDomicilio ? nombreCliente : esPedidosYa ? nombrePedidosYa : (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido),
        clienteTelefono: telefonoRapido,
        clienteDireccion: esDomicilio ? direccionCliente : '',
        telefonoAlterno: esDomicilio ? telefonoAlterno : '',
        notasEntrega: esDomicilio ? notasEntrega : '',
      };

      const lineas = carrito.map((linea) => {
        const extra = linea.extra || 0;
        return {
          productoId: linea.productoId,
          nombreProducto: linea.nombre,
          precioUnitario: linea.precio,
          costoUnitario: linea.costo || 0,
          servicio: linea.servicio || '',
          presentacion: linea.presentacion || '',
          cantidad: linea.cantidad,
          extra,
          nota: linea.nota || '',
          subtotal: redondear((linea.precio + extra) * linea.cantidad),
        };
      });
      const { ventaId, numeroRecibo } = await DB.registrarVenta(venta, lineas);

      Recibo.abrir({
        id: ventaId,
        numeroRecibo,
        fecha,
        fechaPedido: fecha,
        cajero: vendedor.nombre,
        metodoPago,
        porCobrar: metodoPago === 'pendiente' ? 1 : 0,
        lineas: carrito.slice(),
        costoEnvio,
        total,
        esDomicilio,
        esPedidosYa,
        fechaEntrega,
        entregaConHora,
        telefonoNegocio,
        direccionNegocio,
        clienteNombre: esPedidosYa ? nombrePedidosYa : (nombreCliente || (clienteSeleccionado ? clienteSeleccionado.nombre : nombreRapido)),
        clienteTelefono: esDomicilio ? telefonoCliente : telefonoRapido,
        clienteDireccion: direccionCliente,
        telefonoAlterno,
        notasEntrega,
      }, { textoCerrar: 'Nueva venta' });
      document.getElementById('fondo-cobro').classList.add('oculto');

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
      pintarEstadoCliente();
      mostrarOtrosPagos(false);
      reiniciarEntrega();
      document.getElementById('aviso-pago-despues').classList.add('oculto');
      await cargarClientes();
      renderizarCarrito();
    } catch (err) {
      mostrarError('No se pudo registrar la venta. Intenta de nuevo.');
    } finally {
      botonConfirmarEl.disabled = false;
    }
  });

  const fondoCobroEl = document.getElementById('fondo-cobro');
  // Otras formas de pago (tarjeta, transferencia, depósito) quedan a un toque.
  const botonOtrosPagosEl = document.getElementById('boton-otros-pagos');
  function mostrarOtrosPagos(si) {
    document.querySelectorAll('.chip-pago--otro').forEach((b) => b.classList.toggle('oculto', !si));
    botonOtrosPagosEl.classList.toggle('oculto', si);
  }
  botonOtrosPagosEl.addEventListener('click', () => mostrarOtrosPagos(true));
  document.getElementById('boton-cobrar').addEventListener('click', () => {
    if (!carrito.length) return;
    // La mayoría paga después: viene marcado así.
    if (!metodoPago) document.querySelector('.chip-pago[data-metodo="pendiente"]').click();
    fondoCobroEl.classList.remove('oculto');
  });
  document.getElementById('boton-cerrar-cobro').addEventListener('click', () => fondoCobroEl.classList.add('oculto'));
  document.getElementById('boton-vaciar-pedido').addEventListener('click', () => {
    if (carrito.length > 1 && !window.confirm('¿Quitar todas las prendas de este pedido?')) return;
    carrito = [];
    renderizarCarrito();
  });
  document.getElementById('carrito-toggle').addEventListener('click', (e) => {
    const abierto = document.getElementById('venta-carrito').classList.toggle('abierto');
    e.currentTarget.setAttribute('aria-expanded', String(abierto));
  });
  await cargarProductos();
  await cargarClientes();
  await cargarBancos();
  await cargarAjustes();
  renderizarCarrito();
});
