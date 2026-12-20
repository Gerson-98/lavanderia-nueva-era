/**
 * recibo.js — Recibos y mensajes de WhatsApp (único lugar; lo usan Vender y Pedidos).
 *
 * Hay dos documentos distintos:
 *  - "venta":  recibo de lo YA pagado.
 *  - "recoger": comprobante para venir a recoger la ropa (pedido por cobrar):
 *               sin método de pago, con el día/hora de entrega y el total a pagar.
 *
 * Recibo.abrir(datos, { tipo, alCerrar })  → abre el modal (se crea solo).
 * Recibo.armar(venta, cajero)              → arma `datos` desde una venta guardada.
 * Recibo.mensaje(datos, 'recoger'|'listo'|'venta') → texto para WhatsApp.
 * Recibo.enlaceWhatsApp(telefono, texto)   → URL wa.me (502 + 8 dígitos).
 */
const Recibo = (() => {
  const NEGOCIO = 'Lavandería Nueva Era';
  const moneda = (n) => 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ETIQUETA_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', deposito: 'Depósito', transferencia: 'Transferencia', pedidosya: 'Pedidos Ya', pendiente: 'Por cobrar' };

  /** "viernes, 18 de diciembre" (+ ", 2:00 p. m." si se acordó hora). */
  function textoEntrega(ms, conHora) {
    if (!ms) return '';
    const d = new Date(ms);
    let t = d.toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long' });
    if (conHora) t += ', ' + d.toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' });
    return t;
  }

  function telefonoLimpio(t) {
    const d = String(t || '').replace(/\D/g, '');
    if (d.length === 8) return '502' + d;
    return d.length >= 10 && d.length <= 15 ? d : '';
  }
  function enlaceWhatsApp(telefono, texto) {
    const tel = telefonoLimpio(telefono);
    return `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`;
  }

  function cuantos(d) {
    const n = (d.lineas || []).reduce((a, l) => a + (Number(l.cantidad) || 0), 0);
    return n ? ` · ${n} ${n === 1 ? 'artículo' : 'artículos'}` : '';
  }

  /** Mensajes cortos para el cliente (lo justo: pedido, cuándo y cuánto). */
  function mensaje(d, tipo) {
    const hola = `Hola${d.clienteNombre ? ' ' + d.clienteNombre.split(/\s+/)[0] : ''} 👋`;
    const debe = d.porCobrar === 1 || d.metodoPago === 'pendiente';
    const pagar = debe ? `\n💵 A pagar: *${moneda(d.total)}*` : '';
    const cuando = d.fechaEntrega && d.estado !== 'entregado'
      ? `\n📅 ${d.esDomicilio ? 'Se la llevamos' : 'Recoger'}: ${textoEntrega(d.fechaEntrega, d.entregaConHora)}` : '';
    const tel = d.telefonoNegocio ? `\n📞 ${d.telefonoNegocio}` : '';
    if (tipo === 'listo') {
      const donde = d.esDomicilio ? '\n🛵 Pronto se la llevamos.' : (d.direccionNegocio ? `\n📍 ${d.direccionNegocio}` : '');
      return `${hola}\n¡Su ropa ya está lista! 🧺\n🧾 Pedido #${d.numeroRecibo}${pagar}${donde}\n*${NEGOCIO}*`;
    }
    if (tipo === 'venta') {
      return `${hola}\nGracias por su pago 💙\n🧾 Recibo #${d.numeroRecibo} · *${moneda(d.total)}* (${ETIQUETA_PAGO[d.metodoPago] || ''})${cuando}\n*${NEGOCIO}*${tel}`;
    }
    // recoger: comprobante de recepción
    return `${hola}\nRecibimos su ropa en *${NEGOCIO}*.\n🧾 Pedido #${d.numeroRecibo}${cuantos(d)}${cuando}${pagar}${tel}`;
  }

  /** Datos de recibo a partir de una venta guardada (lee detalle y ajustes). */
  async function armar(venta, cajero) {
    const [detalle, ajustes] = await Promise.all([
      DB.obtenerPorIndice(DB.STORES.DETALLE_VENTA, 'ventaId', venta.id),
      DB.obtenerPorId(DB.STORES.AJUSTES, 1).catch(() => null),
    ]);
    return {
      ...venta,
      cajero: cajero || venta.cobradoPor || '',
      lineas: detalle.map((d) => ({ nombre: d.nombreProducto, precio: d.precioUnitario, cantidad: d.cantidad, extra: d.extra || 0, nota: d.nota || '' })),
      telefonoNegocio: (ajustes && ajustes.telefonoNegocio) || '',
      direccionNegocio: (ajustes && ajustes.direccionNegocio) || '',
    };
  }

  // ------------------------------------------------------------ HTML
  // El día de entrega se imprime mientras el pedido siga pendiente (también en el recibo de pago inmediato).
  const verEntrega = (d, recoger) => !!d.fechaEntrega && (recoger || d.estado !== 'entregado');

  function html(d, tipo) {
    const recoger = tipo === 'recoger';
    const fecha = new Date(recoger ? (d.fechaPedido || d.fecha) : (d.fechaPago || d.fecha)).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' });
    const filas = (d.lineas || []).map((l) => {
      const extra = l.extra || 0;
      const sub = (l.precio + extra) * l.cantidad;
      return `<div class="recibo-linea"><span>${l.cantidad} × ${esc(l.nombre)}${extra > 0 ? ` (+${moneda(extra)} extra c/u)` : ''}</span>${recoger ? '' : `<span>${moneda(sub)}</span>`}</div>${l.nota ? `<div class="recibo-linea-nota"><em>${esc(l.nota)}</em></div>` : ''}`;
    }).join('');
    const envio = d.esDomicilio && d.costoEnvio > 0 ? `<div class="recibo-linea"><span>Envío a domicilio</span><span>${moneda(d.costoEnvio)}</span></div>` : '';
    const dom = d.esDomicilio ? `<div class="recibo-domicilio"><strong>🛵 Entrega a domicilio</strong>${[d.clienteNombre, d.clienteTelefono, d.clienteDireccion, d.telefonoAlterno && 'Tel. alterno: ' + d.telefonoAlterno, d.notasEntrega].filter(Boolean).map((t) => `<div>${esc(t)}</div>`).join('')}</div>` : '';
    const cliente = !d.esDomicilio && d.clienteNombre ? `<div class="recibo-domicilio"><strong>👤 Cliente:</strong> ${esc(d.clienteNombre)}${d.clienteTelefono ? ` · ${esc(d.clienteTelefono)}` : ''}</div>` : '';
    return `
      <h3 class="recibo-titulo">${NEGOCIO}</h3>
      ${d.direccionNegocio ? `<p class="recibo-meta">${esc(d.direccionNegocio)}</p>` : ''}
      ${d.telefonoNegocio ? `<p class="recibo-meta">Tel: ${esc(d.telefonoNegocio)}</p>` : ''}
      <p class="recibo-aviso-tipo recibo-aviso-tipo--${recoger ? 'recoger' : 'venta'}">${recoger ? '🧺 COMPROBANTE PARA RECOGER SU ROPA' : '✅ RECIBO DE PAGO'}</p>
      ${recoger
        ? `<div class="recibo-numero"><small>Pedido</small><strong>#${d.numeroRecibo}</strong></div>
      <p class="recibo-meta">Recibido: ${fecha}${d.cajero ? ' · Atendió: ' + esc(d.cajero) : ''}</p>`
        : `<div class="recibo-sello">PAGADO</div>
      <p class="recibo-meta">Recibo #${d.numeroRecibo} · ${fecha}</p>
      ${d.cajero ? `<p class="recibo-meta">Cobró: ${esc(d.cajero)}</p>` : ''}`}
      <hr class="recibo-separador" />
      ${verEntrega(d, recoger) ? `<div class="recibo-recoger"><span>📅 ${d.esDomicilio ? 'Se la llevamos' : recoger ? 'Pase a recogerla' : 'Pase a recoger su ropa'}</span><strong>${esc(textoEntrega(d.fechaEntrega, d.entregaConHora))}</strong></div>` : ''}
      <div class="recibo-lineas">${filas}</div>
      ${envio}
      <hr class="recibo-separador" />
      <div class="recibo-total"><span>${recoger ? 'A pagar al recoger' : 'Total pagado'}</span><span>${moneda(d.total)}</span></div>
      ${recoger ? '<p class="recibo-pendiente">⏳ Pendiente de pago</p>' : `<p class="recibo-metodo">Pagado con: ${ETIQUETA_PAGO[d.metodoPago] || ''}</p>`}
      ${dom}${cliente}
      <p class="recibo-gracias">${recoger ? 'Presente este comprobante para recoger su ropa.' : '¡Gracias por su preferencia!'}</p>`;
  }

  // ------------------------------------------------------------ imagen (canvas)
  function recortar(ctx, texto, max) {
    if (ctx.measureText(texto).width <= max) return texto;
    let t = texto;
    while (t.length && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }

  function dibujar(canvas, d, tipo) {
    const recoger = tipo === 'recoger';
    const W = 384, M = 24, ESC_ = 1.5;
    const dirLineas = d.direccionNegocio ? ImpresoraBLE.partirTexto(d.direccionNegocio, 44) : [];
    const entregaTxt = verEntrega(d, recoger) ? ImpresoraBLE.partirTexto(textoEntrega(d.fechaEntrega, d.entregaConHora), 26) : [];
    const domLineas = d.esDomicilio ? [d.clienteNombre, d.clienteTelefono, d.clienteDireccion, d.telefonoAlterno && 'Tel. alterno: ' + d.telefonoAlterno, d.notasEntrega].filter(Boolean) : [];
    const notas = (d.lineas || []).filter((l) => l.nota).length;
    let alto = 250 + dirLineas.length * 20 + (d.telefonoNegocio ? 20 : 0) + (d.lineas || []).length * 24 + notas * 16 + 30;
    if (entregaTxt.length) alto += 52 + entregaTxt.length * 26;
    if (d.esDomicilio && d.costoEnvio > 0) alto += 24;
    if (d.esDomicilio) alto += 40 + domLineas.length * 18;
    else if (d.clienteNombre) alto += 30;
    alto += recoger ? 70 : 40;

    canvas.width = W * ESC_;
    canvas.height = alto * ESC_;
    const ctx = canvas.getContext('2d');
    ctx.scale(ESC_, ESC_);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, alto);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    let y = 20;
    const centro = (t, fuente) => { ctx.font = fuente; ctx.textAlign = 'center'; ctx.fillText(recortar(ctx, t, W - M * 2), W / 2, y); };
    const linea = () => { ctx.strokeStyle = '#ccc'; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke(); };

    centro(NEGOCIO, 'bold 20px sans-serif'); y += 30;
    dirLineas.forEach((l) => { centro(l, '13px sans-serif'); y += 20; });
    if (d.telefonoNegocio) { centro(`Tel: ${d.telefonoNegocio}`, '13px sans-serif'); y += 20; }
    y += 4;
    centro(recoger ? 'COMPROBANTE PARA RECOGER' : 'RECIBO DE PAGO', 'bold 15px sans-serif'); y += 22;
    if (recoger) { centro('SU ROPA', 'bold 15px sans-serif'); y += 26; }
    const f = new Date(recoger ? (d.fechaPedido || d.fecha) : (d.fechaPago || d.fecha)).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' });
    if (recoger) {
      // Número de pedido grande, en recuadro: es lo que el cliente presenta.
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.strokeRect(W / 2 - 90, y, 180, 70);
      y += 7;
      centro('PEDIDO', 'bold 12px sans-serif'); y += 16;
      centro(`#${d.numeroRecibo}`, 'bold 34px sans-serif'); y += 57;
      centro(`Recibido: ${f}`, '13px sans-serif'); y += 20;
      if (d.cajero) { centro(`Atendió: ${d.cajero}`, '13px sans-serif'); y += 20; }
    } else {
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
      ctx.strokeRect(W / 2 - 70, y, 140, 38);
      y += 7;
      centro('PAGADO', 'bold 22px sans-serif'); y += 41;
      centro(`Recibo #${d.numeroRecibo} · ${f}`, '13px sans-serif'); y += 20;
      if (d.cajero) { centro(`Cobró: ${d.cajero}`, '13px sans-serif'); y += 20; }
    }
    ctx.lineWidth = 1; y += 4;
    linea(); y += 12;

    if (entregaTxt.length) {
      centro(d.esDomicilio ? 'SE LA LLEVAMOS' : recoger ? 'PASE A RECOGERLA' : 'PASE A RECOGER SU ROPA', 'bold 13px sans-serif'); y += 22;
      entregaTxt.forEach((t) => { centro(t, 'bold 20px sans-serif'); y += 26; });
      y += 8; linea(); y += 12;
    }

    (d.lineas || []).forEach((l) => {
      const extra = l.extra || 0;
      ctx.textAlign = 'left'; ctx.font = '13px sans-serif';
      ctx.fillText(recortar(ctx, `${l.cantidad} x ${l.nombre}`, W - M * 2 - (recoger ? 0 : 70)), M, y);
      if (!recoger) { ctx.textAlign = 'right'; ctx.fillText(moneda((l.precio + extra) * l.cantidad), W - M, y); }
      y += 24;
      if (l.nota) { ctx.textAlign = 'left'; ctx.font = 'italic 11px sans-serif'; ctx.fillText(recortar(ctx, l.nota, W - M * 2), M, y); y += 16; }
    });
    if (d.esDomicilio && d.costoEnvio > 0) {
      ctx.textAlign = 'left'; ctx.font = '13px sans-serif'; ctx.fillText('Envío a domicilio', M, y);
      ctx.textAlign = 'right'; ctx.fillText(moneda(d.costoEnvio), W - M, y); y += 24;
    }
    linea(); y += 14;
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'left'; ctx.fillText(recoger ? 'A pagar al recoger' : 'Total pagado', M, y);
    ctx.textAlign = 'right'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(moneda(d.total), W - M, y); y += 30;
    if (!recoger) { centro(`Pagado con: ${ETIQUETA_PAGO[d.metodoPago] || ''}`, '13px sans-serif'); y += 24; }
    else { centro('PENDIENTE DE PAGO', 'bold 14px sans-serif'); y += 24; }

    ctx.textAlign = 'left';
    if (d.esDomicilio) {
      ctx.font = 'bold 13px sans-serif'; ctx.fillText('🛵 Entrega a domicilio', M, y); y += 18;
      ctx.font = '13px sans-serif';
      domLineas.forEach((t) => { ctx.fillText(recortar(ctx, t, W - M * 2), M, y); y += 18; });
      y += 6;
    } else if (d.clienteNombre) {
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(recortar(ctx, `Cliente: ${d.clienteNombre}`, W - M * 2), M, y); y += 30;
    }
    ctx.textAlign = 'center';
    centro(recoger ? 'Presente este comprobante' : '¡Gracias por su preferencia!', 'italic 13px sans-serif'); y += 18;
    if (recoger) centro('para recoger su ropa.', 'italic 13px sans-serif');

    // Térmicas: solo blanco/negro puro (sin grises) para que no salga borroso.
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = img.data;
    for (let i = 0; i < px.length; i += 4) {
      const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 180 ? 0 : 255;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  }

  // ------------------------------------------------------------ modal
  let fondo = null;
  let actual = null; // { datos, tipo, alCerrar }

  function crear() {
    fondo = document.createElement('div');
    fondo.className = 'fondo-modal oculto';
    fondo.id = 'fondo-recibo-comun';
    fondo.innerHTML = `
      <div class="tarjeta-modal tarjeta-recibo" role="dialog" aria-modal="true">
        <button type="button" class="boton-cerrar-modal-x" data-rc-x aria-label="Cerrar">✕</button>
        <div class="recibo-exito" aria-hidden="true" data-rc-emoji>🎉</div>
        <div class="recibo-contenido" data-rc-contenido></div>
        <canvas data-rc-canvas style="display:none"></canvas>
        <button type="button" class="boton boton-whatsapp" data-rc-wa>💬 Enviar por WhatsApp</button>
        <div class="modal-acciones">
          <button type="button" class="boton boton-secundario" data-rc-imprimir>🖨️ Imprimir</button>
          <button type="button" class="boton boton-secundario" data-rc-compartir>📤 Compartir imagen</button>
        </div>
        <button type="button" class="boton boton-primario" data-rc-cerrar>Listo</button>
        <a class="enlace-descarga oculto" data-rc-descarga download="recibo.png">Descargar imagen del recibo</a>
      </div>`;
    document.body.appendChild(fondo);
    const q = (s) => fondo.querySelector(s);
    const cerrar = () => {
      fondo.classList.add('oculto');
      q('[data-rc-descarga]').classList.add('oculto');
      const cb = actual && actual.alCerrar;
      actual = null;
      if (cb) cb();
    };
    q('[data-rc-x]').addEventListener('click', cerrar);
    q('[data-rc-cerrar]').addEventListener('click', cerrar);
    fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(); });

    q('[data-rc-imprimir]').addEventListener('click', async () => {
      if (!actual) return;
      if (!ImpresoraBLE.disponible()) { window.alert('Este navegador no permite imprimir directo. Abre la app en Bluefy, o usa "Compartir imagen" y envíala a tu app de impresión.'); return; }
      try { await ImpresoraBLE.imprimir({ ...actual.datos, tipoRecibo: actual.tipo }); }
      catch (err) { if (err.name !== 'NotFoundError') window.alert(`No se pudo imprimir: ${err.message}`); }
    });

    // Compartir: imagen si el aparato lo permite; si no, el detalle en texto.
    q('[data-rc-compartir]').addEventListener('click', () => {
      if (!actual) return;
      const { datos, tipo } = actual;
      q('[data-rc-canvas]').toBlob(async (blob) => {
        if (!blob) return;
        const archivo = new File([blob], `recibo-${datos.numeroRecibo}.png`, { type: 'image/png' });
        const texto = mensaje(datos, tipo === 'recoger' ? 'recoger' : 'venta');
        if (navigator.canShare && navigator.canShare({ files: [archivo] }) && navigator.share) {
          try { await navigator.share({ files: [archivo], title: `${NEGOCIO} #${datos.numeroRecibo}`, text: texto }); return; } catch (e) { if (e.name === 'AbortError') return; }
        }
        // Sin compartir imágenes: se ofrece la descarga y se abre WhatsApp con el detalle.
        const a = q('[data-rc-descarga]');
        a.href = URL.createObjectURL(blob);
        a.download = `recibo-${datos.numeroRecibo}.png`;
        a.classList.remove('oculto');
      }, 'image/png');
    });

    q('[data-rc-wa]').addEventListener('click', () => {
      if (!actual) return;
      const { datos, tipo } = actual;
      window.open(enlaceWhatsApp(datos.clienteTelefono, mensaje(datos, tipo === 'recoger' ? 'recoger' : 'venta')), '_blank', 'noopener');
    });
  }

  function abrir(datos, opciones = {}) {
    if (!fondo) crear();
    const tipo = opciones.tipo || (datos.porCobrar === 1 ? 'recoger' : 'venta');
    actual = { datos, tipo, alCerrar: opciones.alCerrar };
    const q = (s) => fondo.querySelector(s);
    q('[data-rc-contenido]').innerHTML = html(datos, tipo);
    q('[data-rc-emoji]').textContent = tipo === 'recoger' ? '🧺' : '🎉';
    q('[data-rc-cerrar]').textContent = opciones.textoCerrar || 'Listo';
    q('[data-rc-wa]').textContent = datos.clienteTelefono ? '💬 Enviar por WhatsApp al cliente' : '💬 Enviar por WhatsApp';
    dibujar(q('[data-rc-canvas]'), datos, tipo);
    q('[data-rc-descarga]').classList.add('oculto');
    fondo.classList.remove('oculto');
  }

  return { abrir, armar, mensaje, enlaceWhatsApp, telefonoLimpio, textoEntrega };
})();
