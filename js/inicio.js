/**
 * inicio.js — Pantalla de inicio con botones grandes (pages/inicio.html).
 */

// Panel "qué hay pendiente": solo lee por índices (rápido aunque haya años de datos).
async function cargarPendientes() {
  const V = DB.STORES.VENTAS;
  const [rec, lav, sec, lis, porCobrar] = (await Promise.all(
    ['recibido', 'lavando', 'secando', 'listo'].map((e) => DB.obtenerPorIndice(V, 'estado', e)).concat([DB.obtenerPorIndice(V, 'porCobrar', 1)])
  )).map((lista) => lista.filter((v) => !v.cancelada));
  const enProceso = [...rec, ...lav, ...sec, ...lis];
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const atrasados = enProceso.filter((v) => v.fechaEntrega && v.fechaEntrega < hoy.getTime()).length;
  const suma = porCobrar.reduce((a, v) => a + (v.total || 0), 0);
  const dinero = (n) => 'Q ' + Number(n).toLocaleString('es-GT', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 });
  if (!enProceso.length && !porCobrar.length) return; // sin pendientes: el panel no estorba
  document.getElementById('ip-proceso').textContent = String(enProceso.length);
  document.getElementById('ip-listos').textContent = String(lis.length);
  document.getElementById('ip-atrasados').textContent = String(atrasados);
  document.getElementById('ip-atraso-wrap').classList.toggle('oculto', atrasados === 0);
  document.querySelector('.inicio-pendientes__item--cobrar').classList.toggle('oculto', porCobrar.length === 0);
  document.getElementById('ip-cobrar').textContent = dinero(suma);
  document.getElementById('ip-cobrar-n').textContent = porCobrar.length === 1 ? '1 pedido por cobrar' : `${porCobrar.length} pedidos por cobrar`;
  document.getElementById('inicio-pendientes').classList.remove('oculto');
}

document.addEventListener('DOMContentLoaded', async () => {
  const sesion = Auth.requerirSesion('../index.html');
  if (!sesion) return;

  document.getElementById('nombre-usuario-activo').textContent = sesion.nombre;

  if (typeof VERSION_SW !== 'undefined') {
    document.getElementById('inicio-version').textContent = `Versión ${VERSION_SW}`;
  }

  if (Auth.esAdministrador(sesion)) {
    document.getElementById('boton-inicio-reportes').classList.remove('oculto');
    document.getElementById('boton-inicio-respaldo').classList.remove('oculto');
    document.getElementById('boton-inicio-usuarios').classList.remove('oculto');
    Auth.hayPinsConfigurados()
      .then(async (hay) => {
        // Solo tiene sentido avisar si hay más de una persona que vende.
        const activos = (await DB.obtenerTodos(DB.STORES.USUARIOS)).filter((u) => u.activo !== false);
        if (!hay && activos.length >= 1) document.getElementById('aviso-codigos').classList.remove('oculto');
      })
      .catch(() => {});
  }

  document.getElementById('boton-salir').addEventListener('click', () => {
    Auth.logout();
    window.location.href = '../index.html';
  });

  const esAdminInicio = Auth.esAdministrador(sesion);
  if (!esAdminInicio) {
    // El cajero no ve el monto vendido: se quita ese dato del resumen.
    const ventasHoyWrap = document.getElementById('resumen-ventas-hoy-wrap');
    if (ventasHoyWrap) ventasHoyWrap.remove();
  }

  await cargarResumenHoy(esAdminInicio);
  cargarPendientes().catch(() => {});
});

function formatearMoneda(monto) {
  return 'Q ' + monto.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function cargarResumenHoy(incluirVentas) {
  const fechaEl = document.getElementById('resumen-fecha-hoy');
  const fechaTexto = new Date().toLocaleDateString('es-GT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  fechaEl.textContent = fechaTexto.charAt(0).toUpperCase() + fechaTexto.slice(1);

  try {
    const cajasRecientes = await DB.ultimosPorIndice(DB.STORES.CAJAS, 'fechaApertura', 5);
    const hayAbierta = cajasRecientes.some((c) => !c.cerrada);
    const estadoCajaEl = document.getElementById('resumen-estado-caja');
    estadoCajaEl.textContent = hayAbierta ? '🟢 Abierta' : '🔒 Cerrada';
    estadoCajaEl.classList.toggle('resumen-hoy-inicio__valor--ok', hayAbierta);
    estadoCajaEl.classList.toggle('resumen-hoy-inicio__valor--alerta', !hayAbierta);

    if (!incluirVentas) return;

    const inicioHoy = new Date();
    inicioHoy.setHours(0, 0, 0, 0);
    const finHoy = new Date();
    finHoy.setHours(23, 59, 59, 999);

    const ventasHoy = (await DB.obtenerRangoIndice(DB.STORES.VENTAS, 'fecha', inicioHoy.getTime(), finHoy.getTime()))
      .filter((v) => !v.cancelada && v.porCobrar !== 1);
    const totalHoy = ventasHoy.reduce((acc, v) => acc + (v.total || 0), 0);
    document.getElementById('resumen-ventas-hoy').textContent = formatearMoneda(totalHoy);
  } catch (err) {
    console.error(err);
  }
}
