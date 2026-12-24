/**
 * pin.js — Ventana para pedir el código de vendedor (3 a 8 números).
 *
 * Pin.pedir(titulo, permiso) → Promise<{ id, nombre, admin } | null>
 *   Pide el código SIEMPRE (también a la administración) y devuelve a la
 *   persona dueña. Si esa persona no tiene el permiso (ver Auth.PERMISOS), lo
 *   dice y vuelve a pedir. permiso 'admin' = solo administración.
 *   Si todavía no hay ningún código creado, avisa y ofrece ir a Usuarios.
 *
 * Pin.exigir(permiso, titulo) → Promise<persona | null>
 *   Para entrar a una sección (Reportes, Productos…): pide el código una vez
 *   y lo recuerda unos minutos en esta pestaña.
 *
 * Pin.adminEn(permiso) → boolean
 *   ¿La sección se abrió con el código de una administradora? (para mostrar
 *   costos y ganancias solo a ella).
 */
const Pin = (() => {
  const MIN = 3;
  const MAX = 8;
  const MAX_FALLOS = 5;
  const ESPERA_MS = 30000;
  const RECUERDO_MS = 10 * 60 * 1000;

  let enCurso = null;
  let fallos = 0;
  let bloqueadoHasta = 0;

  const NOMBRE_PERMISO = {
    vender: 'recibir pedidos',
    cobrar: 'cobrar y entregar pedidos',
    caja: 'abrir o cerrar caja',
    clientes: 'ver clientes',
    precios: 'cambiar precios',
    admin: 'entrar aquí (solo administración)',
  };

  function pedir(titulo = 'Ingresa tu código', permiso = null) {
    // Si ya hay una ventana abierta (ej. doble toque), se comparte la misma.
    if (enCurso) return enCurso;

    const promesa = (async () => {
      let hayPins = true;
      try {
        hayPins = await Auth.hayPinsConfigurados();
      } catch (err) {
        hayPins = true;
      }
      if (!hayPins) {
        avisarSinCodigos();
        return null;
      }
      return mostrarVentana(titulo, permiso);
    })();

    const liberar = () => { enCurso = null; };
    promesa.then(liberar, liberar);
    enCurso = promesa;
    return promesa;
  }

  async function exigir(permiso, titulo) {
    const clave = 'pin_ok_' + permiso;
    try {
      const guardado = JSON.parse(sessionStorage.getItem(clave) || 'null');
      if (guardado && guardado.hasta > Date.now()) return guardado;
    } catch (e) { /* valor viejo: se vuelve a pedir */ }
    const quien = await pedir(titulo, permiso);
    if (!quien) return null;
    const registro = { ...quien, hasta: Date.now() + RECUERDO_MS };
    sessionStorage.setItem(clave, JSON.stringify(registro));
    return registro;
  }

  function adminEn(permiso) {
    try {
      const g = JSON.parse(sessionStorage.getItem('pin_ok_' + permiso) || 'null');
      return !!(g && g.hasta > Date.now() && g.admin);
    } catch (e) {
      return false;
    }
  }

  // ---------- Sin códigos todavía ----------
  function avisarSinCodigos() {
    const sesion = Auth.obtenerSesion();
    const esAdmin = Auth.esAdministrador(sesion);
    const enPages = /\/pages\//.test(location.pathname);
    const fondo = document.createElement('div');
    fondo.className = 'fondo-modal pin-fondo';
    fondo.innerHTML = `
      <div class="tarjeta-modal pin-tarjeta pin-sin-codigos" role="dialog" aria-modal="true">
        <button type="button" class="boton-cerrar-modal-x" aria-label="Cerrar">✕</button>
        <div class="pin-sin-codigos__icono" aria-hidden="true">🔑</div>
        <h3>Primero crea los códigos de vendedor</h3>
        <p>Cada persona pone su código al recibir y al cobrar un pedido. Así queda anotado quién hizo qué.</p>
        ${esAdmin
          ? `<a class="boton boton-primario" href="${enPages ? '' : 'pages/'}usuarios.html">Crear códigos ahora</a>`
          : '<p><b>Pide a la administración que te cree tu código.</b></p>'}
        <button type="button" class="boton boton-secundario" data-cerrar>Ahora no</button>
      </div>`;
    const cerrar = () => fondo.remove();
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo || e.target.closest('.boton-cerrar-modal-x, [data-cerrar]')) cerrar();
    });
    document.body.appendChild(fondo);
  }

  // ---------- Teclado ----------
  function mostrarVentana(titulo, permiso) {
    return new Promise((resolve) => {
      const fondo = document.createElement('div');
      fondo.className = 'fondo-modal pin-fondo';

      const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
      fondo.innerHTML = `
        <div class="tarjeta-modal pin-tarjeta" role="dialog" aria-modal="true">
          <button type="button" class="boton-cerrar-modal-x" aria-label="Cancelar">✕</button>
          <h3 class="pin-titulo"></h3>
          <p class="pin-ayuda">Escribe tu código de vendedor</p>
          <div class="pin-puntos" aria-live="polite"></div>
          <div class="pin-mensaje" aria-live="polite"></div>
          <div class="pin-teclado">
            ${teclas.map((t) => `<button type="button" class="pin-tecla${t === '✓' ? ' pin-tecla--ok' : t === '⌫' ? ' pin-tecla--borrar' : ''}" data-tecla="${t}" aria-label="${t === '✓' ? 'Aceptar' : t === '⌫' ? 'Borrar' : t}">${t}</button>`).join('')}
          </div>
        </div>`;
      fondo.querySelector('.pin-titulo').textContent = titulo;

      const puntosEl = fondo.querySelector('.pin-puntos');
      const mensajeEl = fondo.querySelector('.pin-mensaje');
      const okEl = fondo.querySelector('.pin-tecla--ok');
      let digitos = '';
      let verificando = false;
      let cerrado = false;

      function pintar() {
        const n = Math.max(digitos.length, MIN);
        puntosEl.innerHTML = Array.from({ length: n }, (_, i) => `<span class="${i < digitos.length ? 'pin-punto--lleno' : ''}"></span>`).join('');
        okEl.disabled = digitos.length < MIN;
      }

      function cerrar(resultado) {
        if (cerrado) return;
        cerrado = true;
        document.removeEventListener('keydown', alTeclear);
        fondo.remove();
        resolve(resultado);
      }

      function sacudir() {
        puntosEl.classList.add('pin-puntos--error');
        setTimeout(() => puntosEl.classList.remove('pin-puntos--error'), 400);
      }

      async function comprobar() {
        if (digitos.length < MIN) {
          mensajeEl.textContent = `El código tiene al menos ${MIN} números.`;
          sacudir();
          return;
        }
        if (Date.now() < bloqueadoHasta) {
          const seg = Math.ceil((bloqueadoHasta - Date.now()) / 1000);
          mensajeEl.textContent = `Demasiados intentos. Espera ${seg} segundos.`;
          digitos = '';
          pintar();
          return;
        }
        verificando = true;
        let usuario = null;
        try {
          usuario = await Auth.verificarPin(digitos);
        } catch (err) {
          usuario = null;
        }
        verificando = false;
        if (cerrado) return;
        digitos = '';
        pintar();

        if (usuario) {
          if (!Auth.puede(usuario, permiso)) {
            mensajeEl.textContent = `${(usuario.nombre || '').split(/\s+/)[0]} no puede ${NOMBRE_PERMISO[permiso] || 'hacer esto'}.`;
            sacudir();
            return;
          }
          fallos = 0;
          cerrar({ id: usuario.id, nombre: usuario.nombre, admin: Auth.esAdministrador(usuario) });
          return;
        }
        fallos += 1;
        if (fallos >= MAX_FALLOS) {
          fallos = 0;
          bloqueadoHasta = Date.now() + ESPERA_MS;
          mensajeEl.textContent = 'Demasiados intentos. Espera 30 segundos.';
        } else {
          mensajeEl.textContent = 'Código incorrecto. Intenta de nuevo.';
        }
        sacudir();
      }

      function presionar(tecla) {
        if (verificando || cerrado) return;
        if (tecla === '✓') return comprobar();
        mensajeEl.textContent = '';
        if (tecla === '⌫') digitos = digitos.slice(0, -1);
        else if (digitos.length < MAX) digitos += tecla;
        pintar();
      }

      function alTeclear(e) {
        if (e.key === 'Escape') return cerrar(null);
        if (/^\d$/.test(e.key)) presionar(e.key);
        else if (e.key === 'Backspace') presionar('⌫');
        else if (e.key === 'Enter') { e.preventDefault(); presionar('✓'); }
      }

      fondo.querySelectorAll('.pin-tecla').forEach((b) => {
        b.addEventListener('click', () => presionar(b.dataset.tecla));
      });
      fondo.querySelector('.boton-cerrar-modal-x').addEventListener('click', () => cerrar(null));
      fondo.addEventListener('click', (e) => {
        if (e.target === fondo) cerrar(null);
      });
      document.addEventListener('keydown', alTeclear);

      pintar();
      if (document.activeElement) document.activeElement.blur();
      document.body.appendChild(fondo);
    });
  }

  return { pedir, exigir, adminEn, MIN, MAX };
})();
