/**
 * precios-rapidos.js — Hoja "✏️ Precios" que se abre desde Vender.
 *
 * Pensada para la dueña: todos los precios en una sola lista, se toca el
 * número, se escribe el nuevo y se guarda solo (sin botón Guardar). Desde
 * aquí mismo se agrega una prenda nueva. Nombres y quitar prendas siguen en
 * la página Productos.
 *
 * Al cambiar algo dispara `productos-cambiaron` en window para que la pantalla
 * que lo abrió se repinte.
 */
const PreciosRapidos = (() => {
  let fondo = null;
  let listaEl = null;
  let formEl = null;
  let productos = [];
  let desdeNuevo = false; // el formulario se abrió directo (sin lista de precios)
  let modoCostos = false; // lista de costos (solo administración)
  let toastTimer = null;

  const esc = (t) => { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const num = (v) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
  const vacio = (v) => v == null || v === '';
  const avisar = (detail = {}) => window.dispatchEvent(new CustomEvent('productos-cambiaron', { detail }));

  function crear() {
    fondo = document.createElement('div');
    fondo.className = 'fondo-modal oculto';
    fondo.id = 'fondo-precios';
    fondo.innerHTML = `
      <div class="tarjeta-modal precios-hoja" role="dialog" aria-modal="true" aria-labelledby="precios-titulo">
        <button type="button" class="boton-cerrar-modal-x" data-cerrar aria-label="Cerrar">✕</button>
        <h3 id="precios-titulo">Precios</h3>
        <p class="precios-hoja__ayuda"></p>
        <button type="button" class="boton boton-primario precios-hoja__agregar" data-abrir-form>＋ Agregar prenda nueva</button>
        <form class="precios-form oculto" novalidate></form>
        <div class="precios-lista"></div>
        <p class="precios-hoja__pie">Para cambiar el nombre o quitar una prenda, entra a <a href="productos.html">Productos</a>.</p>
        <div class="precios-aviso" role="status" aria-live="polite"></div>
      </div>`;
    document.body.appendChild(fondo);
    listaEl = fondo.querySelector('.precios-lista');
    formEl = fondo.querySelector('.precios-form');
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo || e.target.closest('[data-cerrar]')) cerrar();
      if (e.target.closest('[data-abrir-form]')) abrirFormulario();
    });
    listaEl.addEventListener('change', guardarCampo);
    // Al tocar un precio se selecciona todo: así se escribe encima sin borrar.
    fondo.addEventListener('focusin', (e) => { if (e.target.matches('input[inputmode="decimal"]')) setTimeout(() => e.target.select(), 0); });
  }

  function mensaje(texto, error = false) {
    const el = fondo.querySelector('.precios-aviso');
    el.textContent = texto;
    el.classList.toggle('error', error);
    el.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('visible'), 1800);
  }

  async function cargar() {
    productos = (await DB.obtenerTodos(DB.STORES.PRODUCTOS)).filter((p) => p.activo !== false);
  }

  function categorias() {
    const orden = ['Ropa', 'Ropa de cama', 'Zapatos'];
    const set = new Set(productos.map((p) => (p.categoria || 'Otros').trim()));
    return [...set].sort((a, b) => ((orden.indexOf(a) + 1 || 99) - (orden.indexOf(b) + 1 || 99)) || a.localeCompare(b));
  }

  const campo = (id, clave, etiqueta, valor, placeholder = '') => `
    <label class="precio-campo">
      <span>${etiqueta}</span>
      <span class="precio-campo__caja">Q<input type="text" inputmode="decimal" autocomplete="off" data-id="${id}" data-clave="${clave}" value="${vacio(valor) ? '' : esc(valor)}" placeholder="${placeholder}" aria-label="${etiqueta}" /></span>
    </label>`;

  const sinCosto = (p) => vacio(p.costo) && vacio(p.costoSecado);

  function pintar() {
    const ayuda = fondo.querySelector('.precios-hoja__ayuda');
    if (modoCostos) {
      const faltan = productos.filter(sinCosto).length;
      ayuda.innerHTML = `Lo que <b>a ti</b> te cuesta lavar y secar cada prenda (jabón, luz, agua, gas…). Se usa para calcular la ganancia. <b>Se guarda solo.</b>${faltan ? `<span class="costos-faltan">Faltan ${faltan} ${faltan === 1 ? 'prenda' : 'prendas'} sin costo</span>` : '<span class="costos-faltan costos-faltan--ok">✓ Todas las prendas tienen costo</span>'}`;
    } else {
      ayuda.innerHTML = 'Toca un precio, escribe el nuevo y listo: <b>se guarda solo</b>.';
    }
    listaEl.innerHTML = categorias().map((cat) => {
      const filas = productos.filter((p) => (p.categoria || 'Otros').trim() === cat).sort((a, b) => a.id - b.id).map((p) => {
        if (modoCostos) {
          return `
        <div class="precio-fila${sinCosto(p) ? ' precio-fila--sin-costo' : ''}" data-fila="${p.id}">
          <div class="precio-fila__nombre">${esc(p.nombre)}<small>Cobras ${p.porDocena ? 'la docena ' : ''}Q${esc(p.precio)} lavar · Q${esc(vacio(p.precioSecado) ? p.precio : p.precioSecado)} secar</small></div>
          <div class="precio-fila__campos">
            ${campo(p.id, 'costo', p.porDocena ? 'Te cuesta lavar docena' : 'Te cuesta lavar', p.costo, '0')}
            ${campo(p.id, 'costoSecado', p.porDocena ? 'Te cuesta secar docena' : 'Te cuesta secar', p.costoSecado, '0')}
          </div>
        </div>`;
        }
        const sec = vacio(p.precioSecado) ? p.precio : p.precioSecado;
        return `
        <div class="precio-fila" data-fila="${p.id}">
          <div class="precio-fila__nombre">${esc(p.nombre)}${p.porDocena ? '<small>por docena · media docena = mitad</small>' : ''}</div>
          <div class="precio-fila__campos">
            ${campo(p.id, 'precio', p.porDocena ? 'Lavar docena' : 'Lavar', p.precio)}
            ${campo(p.id, 'precioSecado', p.porDocena ? 'Secar docena' : 'Secar', sec)}
            ${p.porDocena ? campo(p.id, 'precioPieza', 'Lavar pieza', p.precioPieza, ((Number(p.precio) || 0) / 6).toFixed(2)) + campo(p.id, 'precioPiezaSecado', 'Secar pieza', p.precioPiezaSecado, ((Number(sec) || 0) / 6).toFixed(2)) : ''}
          </div>
        </div>`;
      }).join('');
      return `<section class="precios-grupo"><h4>${esc(cat)}</h4>${filas}</section>`;
    }).join('');
  }

  async function guardarCampo(e) {
    const input = e.target;
    if (!input.dataset || !input.dataset.id) return;
    const p = productos.find((x) => x.id === Number(input.dataset.id));
    if (!p) return;
    const clave = input.dataset.clave;
    const esPieza = clave === 'precioPieza' || clave === 'precioPiezaSecado' || clave === 'costo' || clave === 'costoSecado'; // vacío permitido
    let valor = num(input.value);
    if (input.value.trim() === '' && esPieza) valor = null; // vacío = se calcula de la docena
    if (valor === null && !(esPieza && input.value.trim() === '')) {
      input.value = vacio(p[clave]) ? '' : p[clave];
      input.classList.add('precio-campo--mal');
      setTimeout(() => input.classList.remove('precio-campo--mal'), 900);
      mensaje('Escribe solo números, por ejemplo 25 o 2.50', true);
      return;
    }
    if (p[clave] === valor) return;
    p[clave] = valor;
    p.actualizadoEn = Date.now();
    try {
      await DB.actualizar(DB.STORES.PRODUCTOS, p);
      input.value = valor == null ? '' : valor;
      const fila = input.closest('.precio-fila');
      fila.classList.remove('guardado'); void fila.offsetWidth; fila.classList.add('guardado');
      if (modoCostos) { fila.classList.toggle('precio-fila--sin-costo', sinCosto(p)); const f = fondo.querySelector('.costos-faltan'); const n = productos.filter(sinCosto).length; if (f) { f.textContent = n ? `Faltan ${n} ${n === 1 ? 'prenda' : 'prendas'} sin costo` : '✓ Todas las prendas tienen costo'; f.classList.toggle('costos-faltan--ok', !n); } }
      mensaje(`✓ ${p.nombre}: guardado`);
      avisar();
    } catch (err) {
      mensaje('No se pudo guardar. Intenta de nuevo.', true);
    }
  }

  // ---------- Agregar prenda ----------
  function abrirFormulario() {
    const cats = categorias();
    formEl.innerHTML = `
      <h4>Prenda nueva</h4>
      <label class="campo"><span>Nombre</span><input type="text" name="nombre" maxlength="50" placeholder="Ej. Ropa de niño (0 a 2 años)" autocomplete="off" /></label>
      <div class="campo"><span>¿En qué grupo va?</span>
        <div class="segmentos" data-grupo="categoria">${cats.map((c, i) => `<button type="button" class="segmento${i === 0 ? ' activo' : ''}" data-valor="${esc(c)}">${esc(c)}</button>`).join('')}<button type="button" class="segmento" data-valor="__otro">Otro…</button></div>
        <input type="text" name="categoriaOtra" class="oculto" maxlength="30" placeholder="Nombre del grupo nuevo" />
      </div>
      <div class="campo"><span>¿Cómo se cobra?</span>
        <div class="segmentos" data-grupo="modo"><button type="button" class="segmento activo" data-valor="unidad">Por unidad</button><button type="button" class="segmento" data-valor="docena">Por docena</button></div>
      </div>
      <div class="precio-fila__campos">
        ${campo('', 'nuevoLavar', 'Lavar', '', '0')}
        ${campo('', 'nuevoSecar', 'Secar', '', '0')}
      </div>
      <div class="precio-fila__campos oculto" data-solo-docena>
        ${campo('', 'nuevoPiezaLavar', 'Lavar pieza', '', 'auto')}
        ${campo('', 'nuevoPiezaSecar', 'Secar pieza', '', 'auto')}
      </div>
      <p class="precios-form__nota oculto" data-solo-docena>Precios de arriba = una docena. La media docena se cobra a la mitad. Si dejas la pieza vacía se calcula sola.</p>
      <details class="costo-detalle${typeof Pin !== 'undefined' && (Pin.adminEn('precios') || Pin.adminEn('admin')) ? '' : ' oculto'}">
        <summary>💰 Costo para calcular la ganancia <small>(opcional)</small></summary>
        <p class="precios-form__nota">Lo que te cuesta a ti (jabón, luz, agua…) por la misma cantidad del precio.</p>
        <div class="precio-fila__campos">
          ${campo('', 'nuevoCostoLavar', 'Costo lavar', '', '0')}
          ${campo('', 'nuevoCostoSecar', 'Costo secar', '', '0')}
        </div>
      </details>
      <div class="modal-acciones">
        <button type="button" class="boton boton-secundario" data-cancelar>Cancelar</button>
        <button type="submit" class="boton boton-primario">Guardar prenda</button>
      </div>`;
    const estado = { categoria: cats[0] || 'Ropa', modo: 'unidad' };
    formEl.querySelectorAll('.segmentos').forEach((g) => g.addEventListener('click', (e) => {
      const b = e.target.closest('.segmento');
      if (!b) return;
      g.querySelectorAll('.segmento').forEach((x) => x.classList.toggle('activo', x === b));
      estado[g.dataset.grupo] = b.dataset.valor;
      formEl.querySelector('[name=categoriaOtra]').classList.toggle('oculto', estado.categoria !== '__otro');
      formEl.querySelectorAll('[data-solo-docena]').forEach((el) => el.classList.toggle('oculto', estado.modo !== 'docena'));
      formEl.querySelectorAll('.precio-campo span:first-child').forEach((s, i) => {
        if (i === 0) s.textContent = estado.modo === 'docena' ? 'Lavar docena' : 'Lavar';
        if (i === 1) s.textContent = estado.modo === 'docena' ? 'Secar docena' : 'Secar';
      });
    }));
    formEl.querySelector('[data-cancelar]').addEventListener('click', terminarFormulario);
    formEl.onsubmit = async (e) => {
      e.preventDefault();
      const val = (clave) => formEl.querySelector(`[data-clave="${clave}"]`).value.trim();
      const nombre = formEl.querySelector('[name=nombre]').value.trim().replace(/\s+/g, ' ');
      const categoria = estado.categoria === '__otro' ? formEl.querySelector('[name=categoriaOtra]').value.trim() : estado.categoria;
      const lavar = num(val('nuevoLavar'));
      const secar = val('nuevoSecar') === '' ? lavar : num(val('nuevoSecar'));
      if (!nombre) return mensaje('Escribe el nombre de la prenda.', true);
      if (productos.some((p) => norm(p.nombre) === norm(nombre))) return mensaje('Ya existe una prenda con ese nombre.', true);
      if (!categoria) return mensaje('Escribe el nombre del grupo.', true);
      if (lavar === null || val('nuevoLavar') === '' || secar === null) return mensaje('Escribe los precios con números, por ejemplo 15.', true);
      const nueva = { nombre, categoria, precio: lavar, precioSecado: secar, activo: true, creadoEn: Date.now() };
      const cl = num(val('nuevoCostoLavar'));
      const cs = num(val('nuevoCostoSecar'));
      if (val('nuevoCostoLavar') !== '' && cl !== null) nueva.costo = cl;
      if (val('nuevoCostoSecar') !== '' && cs !== null) nueva.costoSecado = cs;
      if (estado.modo === 'docena') {
        nueva.porDocena = true;
        const pl = num(val('nuevoPiezaLavar'));
        const ps = num(val('nuevoPiezaSecar'));
        if (val('nuevoPiezaLavar') !== '' && pl !== null) nueva.precioPieza = pl;
        if (val('nuevoPiezaSecar') !== '' && ps !== null) nueva.precioPiezaSecado = ps;
      }
      const boton = formEl.querySelector('[type=submit]');
      boton.disabled = true;
      try {
        const nuevoId = await DB.agregar(DB.STORES.PRODUCTOS, nueva);
        await cargar();
        pintar();
        avisar({ nuevoId });
        if (desdeNuevo) {
          cerrar(); // se agregó desde Productos/Vender: no hay nada más que mostrar
        } else {
          cerrarFormulario();
          mensaje(`✓ ${nombre} agregada`);
          const fila = [...listaEl.querySelectorAll('.precio-fila__nombre')].find((n) => n.textContent.startsWith(nombre));
          if (fila) { fila.parentElement.classList.add('guardado'); fila.scrollIntoView({ block: 'center' }); }
        }
      } catch (err) {
        mensaje('No se pudo guardar. Intenta de nuevo.', true);
      } finally {
        boton.disabled = false;
      }
    };
    formEl.classList.remove('oculto');
    // Mientras se llena la prenda nueva no se muestra nada más (ni precios ni textos).
    fondo.querySelector('.precios-hoja').classList.add('precios-hoja--form');
    fondo.querySelector('[data-abrir-form]').classList.add('oculto');
    formEl.scrollIntoView({ block: 'start' });
    formEl.querySelector('[name=nombre]').focus();
  }

  // Cancelar: si el formulario se abrió solo (desde Productos) se cierra todo.
  function terminarFormulario() {
    cerrarFormulario();
    if (desdeNuevo) cerrar();
  }

  function cerrarFormulario() {
    fondo.querySelector('.precios-hoja').classList.remove('precios-hoja--form');
    formEl.classList.add('oculto');
    formEl.innerHTML = '';
    fondo.querySelector('[data-abrir-form]').classList.remove('oculto');
  }

  async function abrir({ nuevo = false, costos = false } = {}) {
    if (!fondo) crear();
    await cargar();
    cerrarFormulario();
    desdeNuevo = nuevo;
    modoCostos = costos;
    fondo.querySelector('#precios-titulo').textContent = costos ? '💰 Costos' : 'Precios';
    fondo.querySelector('[data-abrir-form]').classList.toggle('oculto', costos);
    fondo.querySelector('.precios-hoja__pie').classList.toggle('oculto', costos);
    pintar();
    fondo.classList.remove('oculto');
    fondo.querySelector('.precios-hoja').scrollTop = 0;
    if (nuevo) abrirFormulario();
  }

  function cerrar() {
    if (document.activeElement && fondo.contains(document.activeElement)) document.activeElement.blur(); // dispara el guardado pendiente
    fondo.classList.add('oculto');
  }

  return { abrir };
})();

window.PreciosRapidos = PreciosRapidos;
