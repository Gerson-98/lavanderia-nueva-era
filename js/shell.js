/**
 * shell.js — Partes comunes de la barra superior.
 *
 * "Cambiar perfil" reemplaza al antiguo botón "Salir": en lugar de cerrar la
 * sesión y mandar al login (que ya no existe), abre una ventana para elegir
 * con qué perfil seguir (administradora o cajero) y recarga la página con
 * los permisos de ese perfil. Escucha en fase de captura para adelantarse al
 * manejador de cierre de sesión que cada página sigue registrando.
 */
(() => {
  const ETIQUETA_ROL = {
    administrador: 'Administración · acceso completo',
    'dueña': 'Administración · acceso completo',
    cajero: 'Caja · sin reportes ni montos',
  };

  function iniciales(nombre) {
    return (nombre || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');
  }

  async function abrirCambioPerfil() {
    const sesion = Auth.obtenerSesion();
    let usuarios = [];
    try {
      usuarios = (await DB.obtenerTodos(DB.STORES.USUARIOS)).filter((u) => u.activo !== false && u.usuario);
    } catch (err) {
      usuarios = [];
    }

    const fondo = document.createElement('div');
    fondo.className = 'fondo-modal';
    fondo.innerHTML = `
      <div class="tarjeta-modal perfil-tarjeta" role="dialog" aria-modal="true" aria-labelledby="perfil-titulo">
        <button type="button" class="boton-cerrar-modal-x" aria-label="Cerrar">✕</button>
        <h3 id="perfil-titulo">¿Con qué perfil sigues?</h3>
        <div class="perfil-lista"></div>
      </div>`;
    const lista = fondo.querySelector('.perfil-lista');
    usuarios.forEach((u, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'perfil-opcion' + (sesion && sesion.id === u.id ? ' activo' : '');
      b.innerHTML = `<span class="avatar avatar--${i % 4}"></span><span class="perfil-opcion__texto"><strong></strong><small></small></span>`;
      b.querySelector('.avatar').textContent = iniciales(u.nombre);
      b.querySelector('strong').textContent = u.nombre;
      b.querySelector('small').textContent = ETIQUETA_ROL[u.rol] || u.rol;
      b.addEventListener('click', async () => {
        
        // Un cajero no puede quedarse en una página solo para administración.
        const soloAdmin = /\/(reportes|respaldo|usuarios)\.html$/.test(location.pathname);
        if (soloAdmin && !Auth.esAdministrador(u)) window.location.href = 'venta.html';
        else window.location.reload();
      });
      lista.appendChild(b);
    });

    const cerrar = () => fondo.remove();
    fondo.querySelector('.boton-cerrar-modal-x').addEventListener('click', cerrar);
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo) cerrar();
    });
    document.body.appendChild(fondo);
  }

  document.addEventListener(
    'click',
    (e) => {
      const boton = e.target.closest && e.target.closest('#boton-salir');
      if (!boton) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (window.confirm('¿Cerrar sesión?')) {
        Auth.logout();
        window.location.href = location.pathname.includes('/pages/') ? '../index.html' : 'index.html';
      }
    },
    true
  );

  // ---------- Menú inferior (un solo lugar) ----------
  // Cada página trae <nav class="app-nav" data-activa="venta"></nav> vacío y
  // aquí se llena. Para agregar o renombrar una sección, se edita SOLO esta
  // lista (y se crea su página en /pages). Los ids nav-* los usa
  // Auth.aplicarPermisosNav para ocultar lo que un cajero no debe ver.
  const PESTANAS = [
    { pagina: 'inicio', icono: '🏠', texto: 'Inicio' },
    { pagina: 'venta', icono: '🛒', texto: 'Vender' },
    { pagina: 'pedidos', icono: '📋', texto: 'Pedidos' },
    { pagina: 'caja', icono: '💵', texto: 'Caja', id: 'nav-caja' },
    { pagina: 'productos', icono: '🏷️', texto: 'Productos', id: 'nav-productos' },
    { pagina: 'clientes', icono: '👤', texto: 'Clientes', id: 'nav-clientes' },
    { pagina: 'reportes', icono: '📊', texto: 'Reportes', id: 'nav-reportes' },
    { pagina: 'respaldo', icono: '☁️', texto: 'Respaldo', id: 'nav-respaldo' },
    { pagina: 'usuarios', icono: '⚙️', texto: 'Usuarios', id: 'nav-usuarios' },
  ];
  (function construirMenu() {
    const nav = document.querySelector('nav.app-nav[data-activa]');
    if (!nav) return;
    const activa = nav.dataset.activa;
    nav.innerHTML = PESTANAS.map((p) => (
      `<a href="${p.pagina}.html"${p.id ? ` id="${p.id}"` : ''}${p.pagina === activa ? ' class="activo" aria-current="page"' : ''}>` +
      `<span class="tab-ico" aria-hidden="true">${p.icono}</span><span class="tab-txt">${p.texto}</span></a>`
    )).join('');
    // En teléfono el menú se desliza: que la pestaña actual quede a la vista.
    const actual = nav.querySelector('.activo');
    if (actual && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = actual.offsetLeft - (nav.clientWidth - actual.offsetWidth) / 2;
  })();

  // ---------- Anti doble toque (toda la app) ----------
  // En una tablet es fácil tocar dos veces un botón de acción. Si el mismo
  // botón (o el mismo formulario) se activa dos veces en menos de 700 ms, el
  // segundo toque se ignora. Los botones de repetir (+ / − / teclado de
  // código / chips) no están en la lista a propósito: esos sí admiten ráfagas.
  // Las pantallas además deshabilitan su botón mientras guardan.
  const VENTANA_MS = 700;
  const SELECTOR_ACCION = [
    'button[type="submit"]', '.boton-primario', '.boton-cobrar', '.boton-confirmar',
    '.pedido__siguiente', '.pedido__atras', '.modal-acciones button', '.boton-eliminar',
    '.boton-icono--eliminar', '#boton-nueva-venta', '.plista__wa',
  ].join(',');
  const ultimoToque = new WeakMap();
  const pasa = (el) => {
    const ahora = Date.now();
    if (ahora - (ultimoToque.get(el) || 0) < VENTANA_MS) return false;
    ultimoToque.set(el, ahora);
    return true;
  };
  // Además: un doble toque puede caer en OTRO botón, porque el primero abrió o
  // cerró una ventana justo debajo del dedo (ej. tocar dos veces una prenda y
  // que el segundo toque caiga en "Solo lavar"). Dos toques en el mismo lugar
  // sobre cosas distintas en menos de 400 ms = el segundo se ignora.
  const FANTASMA_MS = 400;
  const firma = (el) => (el ? `${el.className}|${el.dataset.accion || el.dataset.tecla || el.id || ''}` : '');
  let previo = { t: 0, x: 0, y: 0, firma: '' };
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !e.detail || !(e.clientX || e.clientY)) return; // teclado o código
    // Casillas y etiquetas: el navegador manda dos clics seguidos por diseño.
    if (e.target.closest('input, select, textarea, label')) return;
    const el = e.target.closest('button, a, tr, .fondo-modal') || e.target;
    const f = firma(el).replace(/ ?(activo|visible|carrito-linea--nueva|en-pedido)\b/g, '');
    const ahora = Date.now();
    const cerca = Math.hypot(e.clientX - previo.x, e.clientY - previo.y) < 24;
    const dt = ahora - previo.t;
    // Estos se vuelven a dibujar al tocarlos: el doble toque borraría dos cosas
    // o abriría y cerraría la fila.
    const borrar = el.matches && el.matches('.boton-icono--eliminar, .boton-eliminar, .plista__fila, .fila-clic');
    if (cerca && ((dt < FANTASMA_MS && f !== previo.firma) || (borrar && dt < VENTANA_MS))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    previo = { t: ahora, x: e.clientX, y: e.clientY, firma: f };
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (!b || !b.matches(SELECTOR_ACCION)) return;
    if (!pasa(b)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('submit', (e) => {
    if (!pasa(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // Los datos viven solo en este aparato: se pide al navegador que no los borre
  // aunque falte espacio (Chrome lo concede a apps instaladas).
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // El nombre del usuario se muestra como "chip" con sus iniciales.
  document.addEventListener('DOMContentLoaded', () => {
    const sesion = Auth.obtenerSesion();
    const nombreEl = document.getElementById('nombre-usuario-activo');
    if (sesion && nombreEl) {
      nombreEl.dataset.iniciales = iniciales(sesion.nombre);
      nombreEl.title = Auth.esAdministrador(sesion) ? 'Administración' : 'Vendedor';
    }
    if (sesion) protegerPagina(sesion);
  });

  // Permisos al día: si la administración le cambió los permisos a esta
  // cuenta, se toman de la base (la sesión guardada puede ser vieja). Y las
  // secciones delicadas piden código cuando hay vendedores con código, porque
  // en una tablet compartida la sesión abierta suele ser la de la dueña.
  const PAGINA = (location.pathname.match(/\/(\w+)\.html$/) || [])[1] || '';
  const SECCION_CON_CODIGO = { productos: ['precios', 'Entrar a Productos'], reportes: ['admin', 'Entrar a Reportes'] };
  async function protegerPagina(sesion) {
    try {
      const u = await DB.obtenerPorId(DB.STORES.USUARIOS, sesion.id);
      if (!u || u.activo === false) {
        Auth.logout();
        window.location.href = '../index.html';
        return;
      }
      if (u.rol !== sesion.rol || JSON.stringify(u.permisos || null) !== JSON.stringify(sesion.permisos || null)) {
        Object.assign(sesion, { rol: u.rol, permisos: u.permisos });
        localStorage.setItem('lavanderia_sesion', JSON.stringify(sesion));
        Auth.aplicarPermisosNav(sesion);
      }
      const permiso = Auth.PERMISO_PAGINA[PAGINA];
      if (permiso && !Auth.puede(sesion, permiso)) {
        window.location.href = 'venta.html';
        return;
      }
      const sec = SECCION_CON_CODIGO[PAGINA];
      if (sec && typeof Pin !== 'undefined') {
        // Mientras se pide el código, el contenido no se ve (cifras de ganancia, precios).
        document.body.classList.add('esperando-codigo');
        const quien = await Pin.exigir(sec[0], sec[1]);
        if (!quien) { window.location.href = 'venta.html'; return; }
        document.body.classList.remove('esperando-codigo');
        window.dispatchEvent(new CustomEvent('codigo-ok', { detail: quien }));
      }
    } catch (err) { /* sin base todavía: la página sigue como estaba */ }
  }

  window.Shell = { abrirCambioPerfil, iniciales };
})();
