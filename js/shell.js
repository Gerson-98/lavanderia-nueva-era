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

  // El nombre del usuario se muestra como "chip" con sus iniciales.
  document.addEventListener('DOMContentLoaded', () => {
    const sesion = Auth.obtenerSesion();
    const nombreEl = document.getElementById('nombre-usuario-activo');
    if (sesion && nombreEl) {
      nombreEl.dataset.iniciales = iniciales(sesion.nombre);
      nombreEl.title = Auth.esAdministrador(sesion) ? 'Administración' : 'Cajero';
    }
  });

  window.Shell = { abrirCambioPerfil, iniciales };
})();
