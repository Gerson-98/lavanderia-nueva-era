/**
 * app.js — Arranque (index.html).
 *  - Primera vez (no hay usuarios): pantalla para crear la cuenta de
 *    administración; carga el catálogo de servicios y entra.
 *  - Con sesión iniciada: entra directo a Pedidos.
 *  - Sin sesión: inicio de sesión con usuario y contraseña.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const textoEl = $('arranque-texto');
  const reintentarEl = $('arranque-reintentar');
  reintentarEl.addEventListener('click', () => window.location.reload());

  const DESTINO = 'pages/venta.html';
  const MAX_FALLOS = 5;
  const ESPERA_MS = 30000;
  let fallos = 0;
  let bloqueadoHasta = 0;
  let modoSetup = false;

  const form = $('form-acceso');
  const errorEl = $('acceso-error');
  const botonEl = $('acceso-boton');

  function mostrarError(t) {
    errorEl.textContent = t;
    errorEl.classList.toggle('visible', !!t);
  }

  function prepararFormulario() {
    $('vista-arranque').classList.add('oculto');
    $('vista-acceso').classList.remove('oculto');
    if (modoSetup) {
      $('acceso-subtitulo').textContent = 'Bienvenida. Crea la cuenta de administración para empezar.';
      $('campo-nombre').classList.remove('oculto');
      $('campo-password2').classList.remove('oculto');
      $('campo-pin').classList.remove('oculto');
      $('acceso-password').autocomplete = 'new-password';
      botonEl.textContent = 'Crear cuenta y empezar';
      $('acceso-nota').textContent = 'Anota tu usuario y contraseña en un lugar seguro: sirven para abrir la app.';
      $('acceso-nombre').focus();
    } else {
      $('acceso-subtitulo').textContent = 'Inicia sesión para continuar';
      $('campo-nombre').classList.add('oculto');
      $('campo-password2').classList.add('oculto');
      $('campo-pin').classList.add('oculto');
      botonEl.textContent = 'Entrar';
      const ultimo = localStorage.getItem('lavanderia_ultimo_usuario') || '';
      $('acceso-usuario').value = ultimo;
      (ultimo ? $('acceso-password') : $('acceso-usuario')).focus();
    }
  }

  $('acceso-ojo').addEventListener('click', () => {
    const campos = [$('acceso-password'), $('acceso-password2')];
    const ver = campos[0].type === 'password';
    campos.forEach((c) => { c.type = ver ? 'text' : 'password'; });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    mostrarError('');
    if (botonEl.disabled) return;
    const usuario = $('acceso-usuario').value.trim().toLowerCase();
    const password = $('acceso-password').value;
    if (!usuario || !password) return mostrarError('Escribe tu usuario y tu contraseña.');

    botonEl.disabled = true;
    try {
      if (modoSetup) {
        const nombre = $('acceso-nombre').value.trim();
        if (!nombre) throw new Error('Escribe tu nombre.');
        if (!/^[a-z0-9._-]{3,}$/.test(usuario)) throw new Error('El usuario debe tener al menos 3 letras o números, sin espacios.');
        if (password.length < 4) throw new Error('La contraseña debe tener al menos 4 caracteres.');
        const pin = $('acceso-pin').value.trim();
        if (!/^\d{3,8}$/.test(pin)) throw new Error('Tu código de vendedor debe tener de 3 a 8 números.');
        if (password !== $('acceso-password2').value) throw new Error('Las contraseñas no coinciden.');
        if (await Auth.existeAlgunUsuario()) throw new Error('Ya existe una cuenta. Recarga la página.');
        const creada = await Auth.crearUsuario({ nombre, usuario, password, rol: 'administrador' });
        await Auth.establecerPin(creada.id, pin);
        await Inicial.sembrar();
      } else {
        if (Date.now() < bloqueadoHasta) {
          throw new Error(`Demasiados intentos. Espera ${Math.ceil((bloqueadoHasta - Date.now()) / 1000)} segundos.`);
        }
        try {
          await Auth.login(usuario, password);
          fallos = 0;
        } catch (err) {
          fallos += 1;
          if (fallos >= MAX_FALLOS) {
            fallos = 0;
            bloqueadoHasta = Date.now() + ESPERA_MS;
            throw new Error('Demasiados intentos. Espera 30 segundos.');
          }
          throw err;
        }
      }
      if (modoSetup) await Auth.login(usuario, password);
      localStorage.setItem('lavanderia_ultimo_usuario', usuario);
      window.location.replace(DESTINO);
    } catch (err) {
      mostrarError(err.message || 'No se pudo continuar. Intenta de nuevo.');
      if (!modoSetup) $('acceso-password').value = ''; // al crear la cuenta no se borra lo escrito
      botonEl.disabled = false;
    }
  });

  try {
    if (Auth.obtenerSesion()) {
      // La sesión guardada debe seguir siendo de un usuario activo.
      const s = Auth.obtenerSesion();
      const u = await DB.obtenerPorId(DB.STORES.USUARIOS, s.id);
      if (u && u.activo !== false) {
        window.location.replace(DESTINO);
        return;
      }
      Auth.logout();
    }
    modoSetup = !(await Auth.existeAlgunUsuario());
    prepararFormulario();
  } catch (err) {
    console.error(err);
    textoEl.textContent = 'No se pudo abrir la app. Intenta de nuevo.';
    reintentarEl.classList.remove('oculto');
  }
});
