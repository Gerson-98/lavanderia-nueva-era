/**
 * cobro-pendiente.js — Cobrar un pedido que se dejó "por cobrar" (paga después).
 *
 * Hoja pequeña: total, forma de pago (con vuelto si es efectivo) y "Cobrar".
 * El dinero entra en la caja ABIERTA de hoy (no en la del día del pedido) y la
 * venta pasa a contarse en la fecha del cobro; la fecha original se conserva
 * en `fechaPedido`. Sin caja abierta no se puede cobrar.
 *
 * CobroPendiente.abrir(venta, { permitirSinCobrar }) → Promise<'cobrado'|'sin-cobrar'|null>
 */
const CobroPendiente = (() => {
  let fondo = null;
  let resolver = null;
  let venta = null;
  let metodo = null;
  let guardando = false;

  const dinero = (m) => 'Q ' + Number(m || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const $ = (sel) => fondo.querySelector(sel);

  function crear() {
    fondo = document.createElement('div');
    fondo.className = 'fondo-modal oculto';
    fondo.id = 'fondo-cobro-pendiente';
    fondo.innerHTML = `
      <div class="tarjeta-modal cobro-pend" role="dialog" aria-modal="true" aria-labelledby="cp-titulo">
        <button type="button" class="boton-cerrar-modal-x" data-cp-cerrar aria-label="Cerrar">✕</button>
        <h3 id="cp-titulo">Cobrar pedido</h3>
        <p class="cp-quien"></p>
        <div class="cp-total"><span>Total a cobrar</span><strong></strong></div>
        <h4 class="cobro-paso">¿Cómo paga?</h4>
        <div class="metodo-pago">
          <button type="button" class="chip-pago" data-cp-metodo="efectivo"><span aria-hidden="true">💵</span>Efectivo</button>
          <button type="button" class="chip-pago chip-pago--otro oculto" data-cp-metodo="tarjeta"><span aria-hidden="true">💳</span>Tarjeta</button>
          <button type="button" class="chip-pago chip-pago--otro oculto" data-cp-metodo="transferencia"><span aria-hidden="true">📲</span>Transferencia</button>
          <button type="button" class="chip-pago chip-pago--otro oculto" data-cp-metodo="deposito"><span aria-hidden="true">🏦</span>Depósito</button>
        </div>
        <button type="button" class="enlace-otros-pagos" data-cp-otros>Otra forma de pago ▾</button>
        <div class="campo campo--compacto oculto" data-cp-efectivo>
          <label for="cp-recibido">¿Con cuánto paga?</label>
          <div class="billetes-rapidos">
            <button type="button" class="chip-billete" data-cp-monto="exacto">Exacto</button>
            <button type="button" class="chip-billete" data-cp-monto="20">Q20</button>
            <button type="button" class="chip-billete" data-cp-monto="50">Q50</button>
            <button type="button" class="chip-billete" data-cp-monto="100">Q100</button>
            <button type="button" class="chip-billete" data-cp-monto="200">Q200</button>
          </div>
          <input type="number" id="cp-recibido" min="0" step="0.01" inputmode="decimal" placeholder="0.00" />
          <div class="resultado-vuelto oculto" data-cp-vuelto></div>
        </div>
        <div class="mensaje-error" data-cp-error role="alert"></div>
        <button type="button" class="boton boton-primario boton-confirmar" data-cp-confirmar>✅ Cobrar</button>
        <button type="button" class="boton boton-secundario cp-sin oculto" data-cp-sin>Entregar sin cobrar (queda por cobrar)</button>
      </div>`;
    document.body.appendChild(fondo);
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo || e.target.closest('[data-cp-cerrar]')) return cerrar(null);
      const m = e.target.closest('[data-cp-metodo]');
      if (m) return elegirMetodo(m.dataset.cpMetodo);
      const b = e.target.closest('[data-cp-monto]');
      if (b) {
        const v = b.dataset.cpMonto === 'exacto' ? venta.total : parseFloat(b.dataset.cpMonto);
        $('#cp-recibido').value = String(Math.round(v * 100) / 100);
        return vuelto();
      }
      if (e.target.closest('[data-cp-otros]')) return mostrarOtros(true);
      if (e.target.closest('[data-cp-confirmar]')) return confirmar();
      if (e.target.closest('[data-cp-sin]')) return cerrar('sin-cobrar');
    });
    $('#cp-recibido').addEventListener('input', vuelto);
  }

  function elegirMetodo(m) {
    metodo = m;
    fondo.querySelectorAll('[data-cp-metodo]').forEach((b) => b.classList.toggle('activo', b.dataset.cpMetodo === m));
    $('[data-cp-efectivo]').classList.toggle('oculto', m !== 'efectivo');
    error('');
  }

  function mostrarOtros(si) {
    fondo.querySelectorAll('.chip-pago--otro').forEach((b) => b.classList.toggle('oculto', !si));
    $('[data-cp-otros]').classList.toggle('oculto', si);
  }

  function vuelto() {
    const r = parseFloat($('#cp-recibido').value);
    const el = $('[data-cp-vuelto]');
    if (isNaN(r)) return el.classList.add('oculto');
    const d = r - venta.total;
    el.classList.remove('oculto');
    el.textContent = d < -0.005 ? `Falta ${dinero(-d)}` : `Vuelto: ${dinero(d)}`;
    el.classList.toggle('resultado-vuelto--falta', d < -0.005);
    el.classList.toggle('resultado-vuelto--ok', d >= -0.005);
  }

  function error(t) {
    const el = $('[data-cp-error]');
    el.textContent = t;
    el.classList.toggle('visible', !!t);
  }

  function cerrar(resultado) {
    if (!fondo) return;
    fondo.classList.add('oculto');
    const r = resolver;
    resolver = null;
    guardando = false;
    if (r) r(resultado);
  }

  async function cajaAbierta() {
    const recientes = await DB.ultimosPorIndice(DB.STORES.CAJAS, 'fechaApertura', 5);
    return recientes.find((c) => !c.cerrada) || null;
  }

  async function confirmar() {
    if (guardando) return;
    if (!metodo) return error('Elige cómo paga.');
    if (metodo === 'efectivo') {
      const r = parseFloat($('#cp-recibido').value);
      if (isNaN(r)) return error('Escribe con cuánto paga (o toca "Exacto").');
      if (r < venta.total - 0.005) return error(`Lo que paga no alcanza: faltan ${dinero(venta.total - r)}.`);
    }
    guardando = true;
    const boton = $('[data-cp-confirmar]');
    boton.disabled = true;
    try {
      const caja = await cajaAbierta();
      if (!caja) {
        error('Primero abre la caja (pestaña Caja) para poder cobrar.');
        return;
      }
      // Quién cobra: código de vendedor (queda registrado en el pedido).
      const quien = await Pin.pedir('Cobrar pedido', 'cobrar');
      if (!quien) return;
      // Se vuelve a leer la venta: si otro cobro ya la pagó, no se cobra dos veces.
      const actual = await DB.obtenerPorId(DB.STORES.VENTAS, venta.id);
      if (!actual || actual.cancelada || actual.porCobrar !== 1) {
        error(actual && actual.cancelada ? 'Este pedido fue cancelado.' : 'Este pedido ya fue cobrado.');
        return;
      }
      const ahora = Date.now();
      const nueva = { ...actual, metodoPago: metodo, cajaId: caja.id, fechaPedido: actual.fechaPedido || actual.fecha, fecha: ahora, fechaPago: ahora, cobradoPorId: quien.id, cobradoPor: quien.nombre };
      delete nueva.porCobrar;
      await DB.actualizar(DB.STORES.VENTAS, nueva);
      Object.assign(venta, nueva);
      delete venta.porCobrar;
      cerrar('cobrado');
    } catch (err) {
      error('No se pudo cobrar. Intenta de nuevo.');
    } finally {
      boton.disabled = false;
      guardando = false;
    }
  }

  function abrir(v, { permitirSinCobrar = false, cliente = '' } = {}) {
    if (!fondo) crear();
    if (resolver) resolver(null);
    venta = v;
    metodo = null;
    guardando = false;
    fondo.querySelectorAll('[data-cp-metodo]').forEach((b) => b.classList.remove('activo'));
    $('[data-cp-efectivo]').classList.add('oculto');
    $('#cp-recibido').value = '';
    $('[data-cp-vuelto]').classList.add('oculto');
    $('.cp-quien').textContent = `Pedido #${v.numeroRecibo}${cliente ? ' · ' + cliente : ''}`;
    $('.cp-total strong').textContent = dinero(v.total);
    fondo.querySelectorAll('[data-cp-monto]').forEach((c) => c.classList.toggle('oculto', c.dataset.cpMonto !== 'exacto' && Number(c.dataset.cpMonto) < v.total));
    $('[data-cp-sin]').classList.toggle('oculto', !permitirSinCobrar);
    error('');
    mostrarOtros(false);
    elegirMetodo('efectivo'); // casi todos pagan en efectivo
    fondo.classList.remove('oculto');
    return new Promise((res) => { resolver = res; });
  }

  return { abrir };
})();
window.CobroPendiente = CobroPendiente;
