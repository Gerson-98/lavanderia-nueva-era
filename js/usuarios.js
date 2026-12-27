/**
 * usuarios.js — CRUD de usuarios del sistema (pages/usuarios.html).
 */

document.addEventListener('DOMContentLoaded', async () => {
  const sesion = Auth.requerirAdmin('../index.html', 'inicio.html');
  if (!sesion) return;

  document.getElementById('nombre-usuario-activo').textContent = sesion.nombre;
  document.getElementById('boton-salir').addEventListener('click', () => {
    Auth.logout();
    window.location.href = '../index.html';
  });

  const listaEl = document.getElementById('lista-usuarios');
  const estadoVacioEl = document.getElementById('estado-vacio');
  const fondoModal = document.getElementById('fondo-modal');
  const formUsuario = document.getElementById('form-usuario');
  const tituloModal = document.getElementById('titulo-modal');
  const errorUsuario = document.getElementById('error-usuario');
  const notaPassword = document.getElementById('nota-password');
  const campoActivoWrap = document.getElementById('campo-activo');

  const campoId = document.getElementById('usuario-id');
  const campoNombre = document.getElementById('usuario-nombre');
  const campoLogin = document.getElementById('usuario-login');
  const campoRol = document.getElementById('usuario-rol');
  const campoPassword = document.getElementById('usuario-password');
  const campoPasswordConfirmar = document.getElementById('usuario-password-confirmar');
  const campoActivo = document.getElementById('usuario-activo');
  const campoPin = document.getElementById('usuario-pin');
  const campoQuitarPinWrap = document.getElementById('campo-quitar-pin');
  const campoQuitarPin = document.getElementById('usuario-quitar-pin');

  // ---------- Permisos: interruptores amigables ----------
  // Un vendedor (solo código, sin cuenta) únicamente se identifica al vender y
  // cobrar; los demás permisos son de quienes inician sesión.
  const permisosPara = (soloCodigo) => Auth.PERMISOS.filter((p) => !soloCodigo || p.clave === 'vender' || p.clave === 'cobrar');
  function pintarPermisos(cont, permisos) {
    cont.innerHTML = permisosPara(cont === permisosVendedorEl).map((p) => `
      <label class="permiso">
        <span class="permiso__ico" aria-hidden="true">${p.icono}</span>
        <span class="permiso__txt"><strong>${p.texto}</strong><small>${p.ayuda}</small></span>
        <input type="checkbox" class="interruptor" data-permiso="${p.clave}" ${permisos[p.clave] ? 'checked' : ''} />
      </label>`).join('');
  }
  function leerPermisos(cont) {
    const r = {};
    cont.querySelectorAll('[data-permiso]').forEach((c) => { r[c.dataset.permiso] = c.checked; });
    return r;
  }
  function resumenPermisos(u) {
    const p = Auth.permisosDe(u);
    const si = permisosPara(u.rol === 'vendedor').filter((x) => p[x.clave]).map((x) => x.icono);
    return si.length ? `Puede: ${si.join(' ')}` : 'Sin permisos';
  }
  const permisosUsuarioEl = document.getElementById('usuario-permisos');
  const campoPermisosUsuarioWrap = document.getElementById('campo-usuario-permisos');
  const permisosVendedorEl = document.getElementById('vendedor-permisos');
  campoRol.addEventListener('change', () => {
    campoPermisosUsuarioWrap.classList.toggle('oculto', Auth.esAdministrador({ rol: campoRol.value }));
  });

  // Siempre debe quedar al menos un administrador activo: es quien crea los
  // códigos de venta y administra la app.
  async function esUltimoAdministradorActivo(idUsuario) {
    const usuarios = await Auth.listarUsuarios();
    const objetivo = usuarios.find((u) => u.id === idUsuario);
    if (!objetivo || objetivo.activo === false || !Auth.esAdministrador(objetivo)) return false;
    const otrosAdmins = usuarios.filter(
      (u) => u.id !== idUsuario && u.activo !== false && Auth.esAdministrador(u)
    );
    return otrosAdmins.length === 0;
  }

  // ---------- Datos del negocio (teléfono del recibo) ----------
  const campoTelefonoNegocio = document.getElementById('negocio-telefono');
  const campoDireccionNegocio = document.getElementById('negocio-direccion');
  const botonGuardarNegocio = document.getElementById('boton-guardar-negocio');
  const errorNegocio = document.getElementById('error-negocio');
  const exitoNegocio = document.getElementById('exito-negocio');

  try {
    const ajustes = await DB.obtenerPorId(DB.STORES.AJUSTES, 1);
    campoTelefonoNegocio.value = ajustes && ajustes.telefonoNegocio ? ajustes.telefonoNegocio : '';
    campoDireccionNegocio.value = ajustes && ajustes.direccionNegocio ? ajustes.direccionNegocio : '';
  } catch (err) {
    campoTelefonoNegocio.value = '';
    campoDireccionNegocio.value = '';
  }

  botonGuardarNegocio.addEventListener('click', async () => {
    if (botonGuardarNegocio.disabled) return;
    botonGuardarNegocio.disabled = true;
    errorNegocio.classList.remove('visible');
    exitoNegocio.classList.add('oculto');
    try {
      // Se conserva lo demás de Ajustes (diezmo, versión del catálogo).
      const previos = (await DB.obtenerPorId(DB.STORES.AJUSTES, 1)) || {};
      await DB.actualizar(DB.STORES.AJUSTES, {
        ...previos,
        id: 1,
        telefonoNegocio: campoTelefonoNegocio.value.trim(),
        direccionNegocio: campoDireccionNegocio.value.trim(),
      });
      exitoNegocio.classList.remove('oculto');
    } catch (err) {
      errorNegocio.textContent = 'No se pudo guardar el teléfono.';
      errorNegocio.classList.add('visible');
    } finally {
      botonGuardarNegocio.disabled = false;
    }
  });

  document.getElementById('boton-nuevo-usuario').addEventListener('click', () => {
    abrirModal();
  });

  document.getElementById('boton-cancelar-modal').addEventListener('click', () => {
    cerrarModal();
  });

  document.getElementById('boton-cerrar-modal-x').addEventListener('click', () => {
    cerrarModal();
  });

  fondoModal.addEventListener('click', (e) => {
    if (e.target === fondoModal) cerrarModal();
  });

  formUsuario.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorUsuario.classList.remove('visible');

    const nombre = campoNombre.value.trim();
    const usuario = campoLogin.value.trim().toLowerCase(); // se entra siempre en minúsculas
    const rol = campoRol.value;
    const password = campoPassword.value;
    const passwordConfirmar = campoPasswordConfirmar.value;

    if (!nombre) {
      mostrarErrorUsuario('El nombre es obligatorio.');
      return;
    }

    if (!usuario) {
      mostrarErrorUsuario('El usuario (login) es obligatorio.');
      return;
    }

    const idExistente = campoId.value ? Number(campoId.value) : null;
    if (!/^[a-z0-9._-]{3,}$/.test(usuario)) {
      mostrarErrorUsuario('El usuario debe tener al menos 3 letras o números, sin espacios ni tildes.');
      return;
    }

    // En creación la contraseña es obligatoria; en edición es opcional (vacía = no cambiar).
    const cambiandoPassword = password.length > 0 || passwordConfirmar.length > 0;

    if (!idExistente || cambiandoPassword) {
      if (!idExistente && !password) {
        mostrarErrorUsuario('La contraseña es obligatoria.');
        return;
      }
      if (cambiandoPassword && password.length < 4) {
        mostrarErrorUsuario('La contraseña debe tener al menos 4 caracteres.');
        return;
      }
      if (password !== passwordConfirmar) {
        mostrarErrorUsuario('Las contraseñas no coinciden.');
        return;
      }
    }

    const botonGuardar = formUsuario.querySelector('button[type="submit"]');
    if (botonGuardar.disabled) return;
    botonGuardar.disabled = true;

    try {
      const pin = campoPin.value.trim();
      if (pin) await Auth.validarPinDisponible(pin, idExistente);
      if ((await Auth.listarUsuarios()).some((u) => u.id !== idExistente && u.usuario && u.usuario.toLowerCase() === usuario)) {
        throw new Error('Ese nombre de usuario ya existe.');
      }

      if (idExistente) {
        const pierdeAdmin = rol !== 'administrador' || !campoActivo.checked;
        if (pierdeAdmin && (await esUltimoAdministradorActivo(idExistente))) {
          throw new Error('Debe quedar al menos un administrador activo. Crea otro administrador antes de cambiar o desactivar este.');
        }
        const cambios = { nombre, usuario, rol, activo: campoActivo.checked, permisos: leerPermisos(permisosUsuarioEl) };
        if (cambiandoPassword) cambios.password = password;
        await Auth.actualizarUsuario(idExistente, cambios);
        if (pin) await Auth.establecerPin(idExistente, pin);
        else if (campoQuitarPin.checked) await Auth.quitarPin(idExistente);
      } else {
        const creado = await Auth.crearUsuario({ nombre, usuario, password, rol });
        await Auth.actualizarUsuario(creado.id, { permisos: leerPermisos(permisosUsuarioEl) });
        if (pin) await Auth.establecerPin(creado.id, pin);
      }

      cerrarModal();
      await cargarUsuarios();
    } catch (err) {
      mostrarErrorUsuario(err.message || 'No se pudo guardar el usuario.');
    } finally {
      botonGuardar.disabled = false;
    }
  });

  function mostrarErrorUsuario(mensaje) {
    errorUsuario.textContent = mensaje;
    errorUsuario.classList.add('visible');
  }

  function abrirModal(usuario = null) {
    formUsuario.reset();
    errorUsuario.classList.remove('visible');

    if (usuario) {
      tituloModal.textContent = 'Editar usuario';
      campoId.value = usuario.id;
      campoNombre.value = usuario.nombre;
      campoLogin.value = usuario.usuario;
      campoRol.value = usuario.rol || 'cajero';
      campoPassword.value = '';
      campoPasswordConfirmar.value = '';
      campoActivo.checked = usuario.activo !== false;
      campoQuitarPin.checked = false;
      campoQuitarPinWrap.classList.toggle('oculto', !usuario.pinHash);
      pintarPermisos(permisosUsuarioEl, Auth.permisosDe({ rol: 'cajero', permisos: usuario.permisos }));

      notaPassword.classList.remove('oculto');
      campoActivoWrap.classList.remove('oculto');
    } else {
      tituloModal.textContent = 'Nuevo usuario';
      campoId.value = '';
      campoRol.value = 'cajero';
      campoActivo.checked = true;
      pintarPermisos(permisosUsuarioEl, { ...Auth.PERMISOS_BASE });
      campoQuitarPinWrap.classList.add('oculto');

      notaPassword.classList.add('oculto');
      campoActivoWrap.classList.add('oculto');
    }

    campoRol.dispatchEvent(new Event('change'));
    fondoModal.classList.remove('oculto');
    campoNombre.focus();
  }

  function cerrarModal() {
    fondoModal.classList.add('oculto');
  }

  async function eliminarUsuario(id, nombre) {
    const sesionActual = Auth.obtenerSesion();

    if (sesionActual && sesionActual.id === id) {
      alert('No puedes eliminar tu propia cuenta mientras tienes la sesión iniciada.');
      return;
    }

    if (await esUltimoAdministradorActivo(id)) {
      alert('No puedes eliminar al único administrador. Crea otro administrador primero.');
      return;
    }

    const usuarios = await Auth.listarUsuarios();
    const usuarioAEliminar = usuarios.find((u) => u.id === id);
    const activosRestantes = usuarios.filter(
      (u) => u.activo !== false && u.id !== id && u.rol !== 'vendedor'
    ).length;

    if (usuarioAEliminar && usuarioAEliminar.activo !== false && activosRestantes === 0) {
      alert('No puedes eliminar el último usuario activo. Debe quedar al menos uno para poder acceder a la app.');
      return;
    }

    if (await tieneHistorial(id)) {
      alert(`"${nombre}" ya tiene ventas o movimientos registrados. Para no perder ese registro, desactívalo (Editar > quitar "Activo") en lugar de eliminarlo.`);
      return;
    }

    const confirmado = window.confirm(`¿Eliminar al usuario "${nombre}"?`);
    if (!confirmado) return;

    await Auth.eliminarUsuario(id);
    await cargarUsuarios();
  }

  function etiquetaRol(rol) {
    return Auth.esAdministrador({ rol }) ? 'Administrador' : 'Vendedor con cuenta';
  }

  async function cargarUsuarios() {
    const todos = await Auth.listarUsuarios();
    todos.sort((a, b) => a.nombre.localeCompare(b.nombre));
    pintarVendedores(todos.filter((u) => u.rol === 'vendedor'));
    // Aviso: la dueña sin código cuando ya hay vendedores con código.
    const yo = todos.find((u) => u.id === sesion.id);
    const hayCodigos = todos.some((u) => u.activo !== false && u.pinHash);
    document.getElementById('aviso-mi-codigo').classList.toggle('oculto', !(yo && !yo.pinHash));
    document.getElementById('boton-mi-codigo').onclick = () => yo && abrirModal(yo);
    const usuarios = todos.filter((u) => u.rol !== 'vendedor');

    listaEl.innerHTML = '';

    if (usuarios.length === 0) {
      estadoVacioEl.classList.remove('oculto');
      return;
    }

    estadoVacioEl.classList.add('oculto');

    usuarios.forEach((usuario) => {
      const activo = usuario.activo !== false;
      const tarjeta = document.createElement('div');
      tarjeta.className = 'tarjeta-producto tarjeta-usuario';

      tarjeta.innerHTML = `
        <div class="tarjeta-producto__info">
          <p class="tarjeta-producto__nombre">${escaparHtml(usuario.nombre)}</p>
          <span class="tarjeta-producto__categoria">${escaparHtml(usuario.usuario)}</span>
          <div class="tarjeta-usuario__insignias">
            <span class="insignia-rol insignia-rol--${Auth.esAdministrador({ rol: usuario.rol }) ? 'duena' : 'empleado'}">${etiquetaRol(usuario.rol)}</span>
            <span class="insignia-estado ${activo ? 'insignia-estado--activo' : 'insignia-estado--inactivo'}">${activo ? 'Activo' : 'Inactivo'}</span>
            <span class="insignia-estado ${usuario.pinHash ? 'insignia-estado--activo' : 'insignia-estado--inactivo'}">${usuario.pinHash ? '🔑 Con código' : 'Sin código'}</span>
          </div>
        </div>
        <div class="tarjeta-producto__acciones">
          <button class="boton-icono boton-editar" title="Editar">✏️</button>
          <button class="boton-icono boton-icono--eliminar boton-eliminar" title="Eliminar">🗑️</button>
        </div>
      `;

      tarjeta.querySelector('.boton-editar').addEventListener('click', () => abrirModal(usuario));
      tarjeta.querySelector('.boton-eliminar').addEventListener('click', () =>
        eliminarUsuario(usuario.id, usuario.nombre)
      );

      listaEl.appendChild(tarjeta);
    });
  }

  function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto;
    return div.innerHTML;
  }

  // ---------- Vendedores (solo nombre y código) ----------
  const listaVendedoresEl = document.getElementById('lista-vendedores');
  const estadoVacioVendedoresEl = document.getElementById('estado-vacio-vendedores');
  const fondoVendedor = document.getElementById('fondo-modal-vendedor');
  const formVendedor = document.getElementById('form-vendedor');
  const tituloVendedor = document.getElementById('titulo-modal-vendedor');
  const errorVendedor = document.getElementById('error-vendedor');
  const campoVendedorId = document.getElementById('vendedor-id');
  const campoVendedorNombre = document.getElementById('vendedor-nombre');
  const campoVendedorPin = document.getElementById('vendedor-pin');
  const campoVendedorActivoWrap = document.getElementById('campo-vendedor-activo');
  const campoVendedorActivo = document.getElementById('vendedor-activo');
  const notaPinVendedor = document.getElementById('nota-pin-vendedor');

  function mostrarErrorVendedor(mensaje) {
    errorVendedor.textContent = mensaje;
    errorVendedor.classList.add('visible');
  }

  function cerrarModalVendedor() {
    fondoVendedor.classList.add('oculto');
  }

  function abrirModalVendedor(vendedor = null) {
    formVendedor.reset();
    errorVendedor.classList.remove('visible');
    if (vendedor) {
      tituloVendedor.textContent = 'Editar vendedor';
      campoVendedorId.value = vendedor.id;
      campoVendedorNombre.value = vendedor.nombre;
      campoVendedorActivo.checked = vendedor.activo !== false;
      campoVendedorActivoWrap.classList.remove('oculto');
      notaPinVendedor.textContent = '¿Cambiar su código? Escribe el nuevo aquí. Déjalo vacío para no cambiarlo.';
      pintarPermisos(permisosVendedorEl, Auth.permisosDe(vendedor));
    } else {
      tituloVendedor.textContent = 'Nuevo vendedor';
      campoVendedorId.value = '';
      campoVendedorActivoWrap.classList.add('oculto');
      notaPinVendedor.textContent = 'Cada vendedor debe tener un código distinto.';
      pintarPermisos(permisosVendedorEl, { ...Auth.PERMISOS_BASE });
    }
    fondoVendedor.classList.remove('oculto');
    campoVendedorNombre.focus();
  }

  document.getElementById('boton-nuevo-vendedor').addEventListener('click', () => abrirModalVendedor());
  document.getElementById('boton-cancelar-vendedor').addEventListener('click', cerrarModalVendedor);
  document.getElementById('boton-cerrar-vendedor-x').addEventListener('click', cerrarModalVendedor);
  fondoVendedor.addEventListener('click', (e) => {
    if (e.target === fondoVendedor) cerrarModalVendedor();
  });

  formVendedor.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorVendedor.classList.remove('visible');

    const nombre = campoVendedorNombre.value.trim();
    const pin = campoVendedorPin.value.trim();
    const idExistente = campoVendedorId.value ? Number(campoVendedorId.value) : null;

    if (!nombre) {
      mostrarErrorVendedor('El nombre es obligatorio.');
      return;
    }
    if (!idExistente && !pin) {
      mostrarErrorVendedor('El código es obligatorio (3 o más números).');
      return;
    }

    const botonGuardar = formVendedor.querySelector('button[type="submit"]');
    if (botonGuardar.disabled) return;
    botonGuardar.disabled = true;

    try {
      if (pin) await Auth.validarPinDisponible(pin, idExistente);

      if (idExistente) {
        await Auth.actualizarUsuario(idExistente, { nombre, activo: campoVendedorActivo.checked, permisos: leerPermisos(permisosVendedorEl) });
        if (pin) await Auth.establecerPin(idExistente, pin);
      } else {
        await Auth.crearVendedor({ nombre, pin, permisos: leerPermisos(permisosVendedorEl) });
      }

      cerrarModalVendedor();
      await cargarUsuarios();
    } catch (err) {
      mostrarErrorVendedor(err.message || 'No se pudo guardar el vendedor.');
    } finally {
      botonGuardar.disabled = false;
    }
  });

  // ¿Recibió o cobró pedidos, o movió la caja?
  async function tieneHistorial(id) {
    const [recibidas, cobradas, cajas, gastos] = await Promise.all([
      DB.contarPorIndice(DB.STORES.VENTAS, 'usuarioId', id),
      DB.contarPorIndice(DB.STORES.VENTAS, 'cobradoPorId', id),
      DB.obtenerTodos(DB.STORES.CAJAS),
      DB.obtenerTodos(DB.STORES.GASTOS),
    ]);
    return recibidas + cobradas > 0 ||
      cajas.some((c) => c.usuarioId === id || c.usuarioCierreId === id) ||
      gastos.some((g) => g.usuarioId === id);
  }

  async function eliminarVendedor(vendedor) {
    if (await tieneHistorial(vendedor.id)) {
      alert(`"${vendedor.nombre}" ya tiene ventas o movimientos registrados. Para que sus reportes no se pierdan, desactívalo (Editar > quitar "Vendedor activo") en lugar de eliminarlo.`);
      return;
    }
    if (!window.confirm(`¿Eliminar al vendedor "${vendedor.nombre}"?`)) return;
    await Auth.eliminarUsuario(vendedor.id);
    await cargarUsuarios();
  }

  function pintarVendedores(vendedores) {
    listaVendedoresEl.innerHTML = '';
    if (vendedores.length === 0) {
      estadoVacioVendedoresEl.classList.remove('oculto');
      return;
    }
    estadoVacioVendedoresEl.classList.add('oculto');

    vendedores.forEach((vendedor) => {
      const activo = vendedor.activo !== false;
      const tarjeta = document.createElement('div');
      tarjeta.className = 'tarjeta-producto tarjeta-usuario';
      tarjeta.innerHTML = `
        <div class="tarjeta-producto__info">
          <p class="tarjeta-producto__nombre">${escaparHtml(vendedor.nombre)}</p>
          <div class="tarjeta-usuario__insignias">
            <span class="insignia-rol insignia-rol--empleado">Vendedor</span>
            <span class="insignia-estado insignia-estado--activo">${resumenPermisos(vendedor)}</span>
            <span class="insignia-estado ${activo ? 'insignia-estado--activo' : 'insignia-estado--inactivo'}">${activo ? 'Activo' : 'Inactivo'}</span>
            <span class="insignia-estado ${vendedor.pinHash ? 'insignia-estado--activo' : 'insignia-estado--inactivo'}">${vendedor.pinHash ? '🔑 Con código' : 'Sin código'}</span>
          </div>
        </div>
        <div class="tarjeta-producto__acciones">
          <button class="boton-icono boton-editar" title="Editar">✏️</button>
          <button class="boton-icono boton-icono--eliminar boton-eliminar" title="Eliminar">🗑️</button>
        </div>
      `;
      tarjeta.querySelector('.boton-editar').addEventListener('click', () => abrirModalVendedor(vendedor));
      tarjeta.querySelector('.boton-eliminar').addEventListener('click', () => eliminarVendedor(vendedor));
      listaVendedoresEl.appendChild(tarjeta);
    });
  }

  await cargarUsuarios();
});
