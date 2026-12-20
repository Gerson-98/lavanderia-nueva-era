/**
 * pin.js — Ventana para pedir el código de vendedor (4 dígitos).
 *
 * Pin.pedir(titulo, permiso) → Promise<{ id, nombre } | null>
 *   Pide el código y devuelve a la persona dueña. Si esa persona no tiene el
 *   permiso (ver Auth.PERMISOS), lo dice y vuelve a pedir. Si todavía no hay
 *   ningún código creado, no pregunta y usa a quien tiene la sesión abierta
 *   (así una dueña que trabaja sola nunca ve el teclado).
 *
 *   La administradora sin código puede entrar con su contraseña
 *   ("Entrar con contraseña"), para que nunca quede bloqueada.
 *
 * Pin.exigir(permiso, titulo) → Promise<boolean>
 *   Para entrar a una sección (Reportes, Productos, Precios…): pide el código
 *   una vez y lo recuerda unos minutos en esta pestaña.
 */
const Pin = (() => {
  const LONGITUD = 4;
  const MAX_FALLOS = 5;
  const ESPERA_MS = 30000;
  const RECUERDO_MS = 10 * 60 * 1000;

  let enCurso = null;
  let fallos = 0;
  let bloqueadoHasta = 0;

  const NOMBRE_PERMISO = {
    vender: 'recibir ropa y vender',
    cobrar: 'cobrar y entregar pedidos',
    caja: 'abrir o cerrar caja',
    clientes: 'ver clientes',
    precios: 'cambiar precios',
    reportes: 'ver reportes',
  };

  function pedir(titulo = 'Ingresa tu código', permiso = null) {
    // Si ya hay una ventana abierta (ej. doble toque), se comparte la misma.
    if (enCurso) return enCurso;

    const promesa = (async () => {
      let hayPins = false;
      try {
        hayPins = await Auth.hayPinsConfigurados();
      } catch (err) {
        hayPins = false;
      }
      if (!hayPins) {
        const sesion = Auth.obtenerSesion();
        if (!sesion) return null;
        if (!Auth.puede(sesion, permiso)) {
          alert(`Tu cuenta no tiene permiso para ${NOMBRE_PERMISO[permiso] || 'esto'}.`);
          return null;
        }
        return { id: sesion.id, nombre: sesion.nombre };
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
    const hasta = Number(sessionStorage.getItem(clave) || 0);
    if (hasta > Date.now()) return true;
    const quien = await pedir(titulo, permiso);
    if (!quien) return false;
    sessionStorage.setItem(clave, String(Date.now() + RECUERDO_MS));
    return true;
  }

  function mostrarVentana(titulo, permiso) {
    return new Promise((resolve) => {
      const fondo = document.createElement('div');
      fondo.className = 'fondo-modal pin-fondo';

      const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
      fondo.innerHTML = `
        <div class="tarjeta-modal pin-tarjeta" role="dialog" aria-modal="true">
          <button type="button" class="boton-cerrar-modal-x" aria-label="Cancelar">✕</button>
          <h3 class="pin-titulo"></h3>
          <div class="pin-con-codigo">
            <p class="pin-ayuda">Escribe tu código de vendedor</p>
            <div class="pin-puntos">${'<span></span>'.repeat(LONGITUD)}</div>
            <div class="pin-mensaje" aria-live="polite"></div>
            <div class="pin-teclado">
              ${teclas
                .map((t) => (t === ''
                  ? '<span></span>'
                  : `<button type="button" class="pin-tecla" data-tecla="${t}">${t}</button>`))
                .join('')}
            </div>
            <button type="button" class="pin-usar-clave">🔐 Entrar con contraseña de administración</button>
          </div>
          <form class="pin-con-clave oculto">
            <p class="pin-ayuda">Contraseña de administración</p>
            <input type="password" class="pin-clave" autocomplete="current-password" />
            <div class="pin-mensaje pin-mensaje--clave" aria-live="polite"></div>
            <button type="submit" class="boton boton-primario">Entrar</button>
            <button type="button" class="pin-usar-codigo">🔢 Usar código</button>
          </form>
        </div>`;
      fondo.querySelector('.pin-titulo').textContent = titulo;

      const conCodigoEl = fondo.querySelector('.pin-con-codigo');
      const conClaveEl = fondo.querySelector('.pin-con-clave');
      const claveEl = fondo.querySelector('.pin-clave');
      const puntos = Array.from(fondo.querySelectorAll('.pin-puntos span'));
      const mensajeEl = fondo.querySelector('.pin-mensaje');
      let digitos = '';
      let verificando = false;
      let cerrado = false;

      function pintar() {
        puntos.forEach((p, i) => p.classList.toggle('pin-punto--lleno', i < digitos.length));
      }

      function cerrar(resultado) {
        if (cerrado) return;
        cerrado = true;
        document.removeEventListener('keydown', alTeclear);
        fondo.remove();
        resolve(resultado);
      }

      // ¿La persona identificada puede hacer esto?
      function aceptar(usuario, mensaje) {
        if (!Auth.puede(usuario, permiso)) {
          mensaje.textContent = `${(usuario.nombre || '').split(/\s+/)[0]} no tiene permiso para ${NOMBRE_PERMISO[permiso] || 'esto'}.`;
          return false;
        }
        fallos = 0;
        cerrar({ id: usuario.id, nombre: usuario.nombre });
        return true;
      }

      function sacudir() {
        const el = fondo.querySelector('.pin-puntos');
        el.classList.add('pin-puntos--error');
        setTimeout(() => el.classList.remove('pin-puntos--error'), 400);
      }

      async function comprobar() {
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
          if (!aceptar(usuario, mensajeEl)) sacudir();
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
        mensajeEl.textContent = '';
        if (tecla === '⌫') {
          digitos = digitos.slice(0, -1);
        } else if (digitos.length < LONGITUD) {
          digitos += tecla;
        }
        pintar();
        if (digitos.length === LONGITUD) comprobar();
      }

      function alTeclear(e) {
        if (e.key === 'Escape') return cerrar(null);
        if (conCodigoEl.classList.contains('oculto')) return;
        if (/^\d$/.test(e.key)) presionar(e.key);
        else if (e.key === 'Backspace') presionar('⌫');
      }

      fondo.querySelectorAll('.pin-tecla').forEach((b) => {
        b.addEventListener('click', () => presionar(b.dataset.tecla));
      });
      fondo.querySelector('.pin-usar-clave').addEventListener('click', () => {
        conCodigoEl.classList.add('oculto');
        conClaveEl.classList.remove('oculto');
        claveEl.focus();
      });
      fondo.querySelector('.pin-usar-codigo').addEventListener('click', () => {
        conClaveEl.classList.add('oculto');
        conCodigoEl.classList.remove('oculto');
      });
      conClaveEl.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = fondo.querySelector('.pin-mensaje--clave');
        if (Date.now() < bloqueadoHasta) {
          msg.textContent = 'Demasiados intentos. Espera un momento.';
          return;
        }
        const admin = await Auth.verificarPasswordAdmin(claveEl.value);
        claveEl.value = '';
        if (admin) return aceptar(admin, msg);
        fallos += 1;
        if (fallos >= MAX_FALLOS) {
          fallos = 0;
          bloqueadoHasta = Date.now() + ESPERA_MS;
        }
        msg.textContent = 'Contraseña incorrecta.';
      });
      fondo.querySelector('.boton-cerrar-modal-x').addEventListener('click', () => cerrar(null));
      fondo.addEventListener('click', (e) => {
        if (e.target === fondo) cerrar(null);
      });
      document.addEventListener('keydown', alTeclear);

      document.body.appendChild(fondo);
    });
  }

  return { pedir, exigir };
})();
