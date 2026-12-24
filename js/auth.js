/**
 * auth.js — Hash de contraseñas, login/logout y sesión activa.
 * Todo corre localmente en el navegador; no hay validación contra servidor.
 *
 * Nota: el hash usa una implementación de SHA-256 en JS puro (ver sha256.js)
 * en vez de `crypto.subtle.digest`. La app se instala típicamente accediendo
 * por la IP local (http://192.168.x.x) para poder abrirla desde Safari en el
 * iPad, y `crypto.subtle` solo existe en "contextos seguros" (https o
 * localhost) — en ese http normal queda `undefined` y rompería el login.
 * `crypto.getRandomValues` sí funciona siempre, por eso se sigue usando.
 */

const SESSION_KEY = 'lavanderia_sesion';
// Se usa localStorage (no sessionStorage): en un "Add to Home Screen" de iOS,
// el sistema puede cerrar el proceso de la app en segundo plano para ahorrar
// memoria, y sessionStorage se pierde con eso — obligando a iniciar sesión
// de nuevo a los pocos minutos. localStorage sobrevive a eso.

function generarSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
  return sha256Hex(salt + password);
}

async function crearHashConSalt(password) {
  const salt = generarSalt();
  const hash = await hashPassword(password, salt);
  return { salt, hash };
}

async function verificarPassword(password, salt, hashGuardado) {
  const hash = await hashPassword(password, salt);
  return hash === hashGuardado;
}

const Auth = {
  async crearUsuario({ nombre, usuario, password, rol }) {
    const usuarioExistente = await DB.obtenerUnoPorIndice(
      DB.STORES.USUARIOS,
      'usuario',
      usuario
    );
    if (usuarioExistente) {
      throw new Error('Ese nombre de usuario ya existe.');
    }

    const { salt, hash } = await crearHashConSalt(password);

    const nuevoUsuario = {
      nombre,
      usuario,
      passwordSalt: salt,
      passwordHash: hash,
      rol: rol || 'cajero',
      activo: true,
      creadoEn: Date.now(),
    };

    const id = await DB.agregar(DB.STORES.USUARIOS, nuevoUsuario);
    return { id, ...nuevoUsuario };
  },

  // ---------- Código de vendedor (3 a 8 números) ----------
  // Identifica quién hace cada venta, caja, gasto o cancelación sin tener
  // que iniciar sesión de nuevo. Se guarda cifrado, igual que la contraseña.

  esPinValido(pin) {
    return /^\d{3,8}$/.test(pin || '');
  },

  // Lanza un error si el PIN es inválido o ya lo usa otro usuario.
  async validarPinDisponible(pin, idExcluir = null) {
    if (!this.esPinValido(pin)) {
      throw new Error('El código debe tener de 3 a 8 números.');
    }
    const usuarios = await DB.obtenerTodos(DB.STORES.USUARIOS);
    for (const u of usuarios) {
      if (u.id === idExcluir || !u.pinHash) continue;
      if ((await hashPassword(pin, u.pinSalt)) === u.pinHash) {
        throw new Error('Ese código ya lo usa otro usuario. Elige uno distinto.');
      }
    }
  },

  async establecerPin(id, pin) {
    await this.validarPinDisponible(pin, id);
    const usuario = await DB.obtenerPorId(DB.STORES.USUARIOS, id);
    if (!usuario) throw new Error('Usuario no encontrado.');
    const { salt, hash } = await crearHashConSalt(pin);
    usuario.pinSalt = salt;
    usuario.pinHash = hash;
    await DB.actualizar(DB.STORES.USUARIOS, usuario);
  },

  async quitarPin(id) {
    const usuario = await DB.obtenerPorId(DB.STORES.USUARIOS, id);
    if (!usuario) return;
    delete usuario.pinSalt;
    delete usuario.pinHash;
    await DB.actualizar(DB.STORES.USUARIOS, usuario);
  },

  async hayPinsConfigurados() {
    const usuarios = await DB.obtenerTodos(DB.STORES.USUARIOS);
    return usuarios.some((u) => u.activo !== false && u.pinHash);
  },

  // Devuelve { id, nombre } del usuario activo dueño del PIN, o null.
  async verificarPin(pin) {
    if (!this.esPinValido(pin)) return null;
    const usuarios = await DB.obtenerTodos(DB.STORES.USUARIOS);
    for (const u of usuarios) {
      if (u.activo === false || !u.pinHash) continue;
      if ((await hashPassword(pin, u.pinSalt)) === u.pinHash) {
        return { id: u.id, nombre: u.nombre, rol: u.rol, permisos: u.permisos };
      }
    }
    return null;
  },

  // La administradora puede identificarse con su contraseña cuando no tiene
  // código (así nunca queda bloqueada si los vendedores sí tienen código).
  async verificarPasswordAdmin(password) {
    if (!password) return null;
    const usuarios = await DB.obtenerTodos(DB.STORES.USUARIOS);
    for (const u of usuarios) {
      if (u.activo === false || !u.passwordHash || !this.esAdministrador(u)) continue;
      if (await verificarPassword(password, u.passwordSalt, u.passwordHash)) {
        return { id: u.id, nombre: u.nombre, rol: u.rol, permisos: u.permisos };
      }
    }
    return null;
  },

  // ---------- Permisos (lo que puede hacer cada persona) ----------
  // La administración puede todo. A vendedores y cuentas de caja se les
  // prenden o apagan estos permisos en Usuarios.
  PERMISOS: [
    { clave: 'vender', icono: '🛒', texto: 'Recibir ropa y vender', ayuda: 'Hacer pedidos nuevos en Vender' },
    { clave: 'cobrar', icono: '💵', texto: 'Cobrar y entregar pedidos', ayuda: 'Cobrar lo que quedó por cobrar' },
    { clave: 'caja', icono: '🗄️', texto: 'Abrir y cerrar caja', ayuda: 'También registrar gastos' },
    { clave: 'clientes', icono: '👤', texto: 'Ver y editar clientes', ayuda: 'Pestaña Clientes' },
    { clave: 'precios', icono: '🏷️', texto: 'Cambiar precios y prendas', ayuda: 'Productos y ✏️ Precios' },
  ],
  PERMISOS_BASE: { vender: true, cobrar: true, caja: true, clientes: true, precios: false },

  permisosDe(usuario) {
    if (this.esAdministrador(usuario)) {
      return Object.fromEntries(this.PERMISOS.map((p) => [p.clave, true]));
    }
    return { ...this.PERMISOS_BASE, ...((usuario && usuario.permisos) || {}) };
  },

  puede(usuario, permiso) {
    if (!usuario) return false;
    if (!permiso || this.esAdministrador(usuario)) return true;
    return !!this.permisosDe(usuario)[permiso];
  },

  // Vendedor: solo nombre y código. No tiene usuario ni contraseña, así que
  // no puede iniciar sesión; únicamente se identifica con su código al
  // vender o cuadrar caja.
  async crearVendedor({ nombre, pin, permisos }) {
    await this.validarPinDisponible(pin);
    const { salt, hash } = await crearHashConSalt(pin);
    const nuevo = {
      nombre,
      rol: 'vendedor',
      permisos: permisos || { ...this.PERMISOS_BASE },
      activo: true,
      pinSalt: salt,
      pinHash: hash,
      creadoEn: Date.now(),
    };
    const id = await DB.agregar(DB.STORES.USUARIOS, nuevo);
    return { id, ...nuevo };
  },

  async actualizarUsuario(id, cambios) {
    const usuarioActual = await DB.obtenerPorId(DB.STORES.USUARIOS, id);
    if (!usuarioActual) throw new Error('Usuario no encontrado.');

    if (cambios.password) {
      const { salt, hash } = await crearHashConSalt(cambios.password);
      usuarioActual.passwordSalt = salt;
      usuarioActual.passwordHash = hash;
      delete cambios.password;
    }

    Object.assign(usuarioActual, cambios);
    await DB.actualizar(DB.STORES.USUARIOS, usuarioActual);
    return usuarioActual;
  },

  async eliminarUsuario(id) {
    return DB.eliminar(DB.STORES.USUARIOS, id);
  },

  async listarUsuarios() {
    return DB.obtenerTodos(DB.STORES.USUARIOS);
  },

  async existeAlgunUsuario() {
    const total = await DB.contar(DB.STORES.USUARIOS);
    return total > 0;
  },

  async login(usuario, password) {
    let usuarioEncontrado = await DB.obtenerUnoPorIndice(
      DB.STORES.USUARIOS,
      'usuario',
      usuario
    );
    // Cuentas viejas guardadas con mayúsculas ("Ana"): se aceptan igual.
    if (!usuarioEncontrado) {
      const buscado = String(usuario).toLowerCase();
      usuarioEncontrado = (await DB.obtenerTodos(DB.STORES.USUARIOS)).find((u) => u.usuario && u.usuario.toLowerCase() === buscado);
    }

    if (!usuarioEncontrado || !usuarioEncontrado.activo) {
      throw new Error('Usuario o contraseña incorrectos.');
    }

    const esValido = await verificarPassword(
      password,
      usuarioEncontrado.passwordSalt,
      usuarioEncontrado.passwordHash
    );

    if (!esValido) {
      throw new Error('Usuario o contraseña incorrectos.');
    }

    const sesion = {
      id: usuarioEncontrado.id,
      nombre: usuarioEncontrado.nombre,
      usuario: usuarioEncontrado.usuario,
      rol: usuarioEncontrado.rol,
      permisos: usuarioEncontrado.permisos,
    };

    localStorage.setItem(SESSION_KEY, JSON.stringify(sesion));
    return sesion;
  },

  logout() {
    localStorage.removeItem(SESSION_KEY);
  },

  obtenerSesion() {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (err) {
      // Si el valor guardado llegara a corromperse, esto se llama al
      // inicio de CADA página de la app — sin este try/catch, un solo
      // valor inválido rompería la app entera en todas las pantallas en
      // vez de simplemente pedir iniciar sesión de nuevo.
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
  },

  requerirSesion(redirectA = 'index.html') {
    const sesion = this.obtenerSesion();
    if (!sesion) {
      window.location.href = redirectA;
      return null;
    }
    return sesion;
  },

  // 'dueña' se acepta como alias histórico de 'administrador' (cuentas
  // creadas antes de que existieran roles separados).
  esAdministrador(sesion) {
    return !!sesion && (sesion.rol === 'administrador' || sesion.rol === 'dueña');
  },

  // Quita del menú las pestañas que el cajero no debe ver (Usuarios, Reportes
  // y Respaldo). El acceso directo por URL se bloquea aparte en cada página.
  aplicarPermisosNav(sesion) {
    if (this.esAdministrador(sesion)) return;
    const quitar = ['nav-usuarios', 'nav-respaldo'];
    const p = this.permisosDe(sesion);
    quitar.push('nav-reportes'); // Reportes y ganancias: solo administración
    if (!p.precios) quitar.push('nav-productos');
    if (!p.clientes) quitar.push('nav-clientes');
    if (!p.caja) quitar.push('nav-caja');
    for (const id of quitar) {
      const enlace = document.getElementById(id);
      if (enlace) enlace.remove();
    }
  },

  // Igual que requerirSesion, pero además exige rol administrador.
  // rutaSinPermiso es a dónde mandar a un cajero que intente entrar.
  // Exige sesión y el permiso dado (la administración siempre pasa).
  PERMISO_PAGINA: { caja: 'caja', productos: 'precios', clientes: 'clientes', reportes: 'admin' },

  requerirPermiso(permiso, redirectA = 'index.html', rutaSinPermiso = 'venta.html') {
    const sesion = this.requerirSesion(redirectA);
    if (!sesion) return null;
    if (!this.puede(sesion, permiso)) {
      window.location.href = rutaSinPermiso;
      return null;
    }
    return sesion;
  },

  requerirAdmin(redirectA = 'index.html', rutaSinPermiso = 'inicio.html') {
    const sesion = this.requerirSesion(redirectA);
    if (!sesion) return null;
    if (!this.esAdministrador(sesion)) {
      window.location.href = rutaSinPermiso;
      return null;
    }
    return sesion;
  },
};

window.Auth = Auth;
