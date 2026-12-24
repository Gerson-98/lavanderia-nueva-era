/**
 * db.js — Apertura de IndexedDB y helpers CRUD genéricos.
 * Un solo módulo controla el esquema; todas las páginas importan de aquí.
 */

const DB_NAME = 'LavanderiaDB';
const DB_VERSION = 9;

const STORES = {
  USUARIOS: 'usuarios',
  PRODUCTOS: 'productos',
  VENTAS: 'ventas',
  DETALLE_VENTA: 'detalle_venta',
  CAJAS: 'cajas',
  GASTOS: 'gastos',
  CLIENTES: 'clientes',
  BANCOS: 'bancos',
  AJUSTES: 'ajustes',
};

let dbPromise = null;

function abrirDB() {
  // Se cachea la PROMESA (no el resultado ya resuelto): si varias llamadas
  // llegan antes de que termine de abrir la conexión —muy común, ya que
  // casi cada página dispara varias peticiones en paralelo al cargar—,
  // todas deben compartir la misma apertura en vez de crear conexiones
  // duplicadas a la base de datos.
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORES.USUARIOS)) {
        const usuarios = db.createObjectStore(STORES.USUARIOS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        usuarios.createIndex('usuario', 'usuario', { unique: true });
      }

      if (!db.objectStoreNames.contains(STORES.PRODUCTOS)) {
        const productos = db.createObjectStore(STORES.PRODUCTOS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        productos.createIndex('categoria', 'categoria', { unique: false });
        productos.createIndex('activo', 'activo', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.VENTAS)) {
        const ventas = db.createObjectStore(STORES.VENTAS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        ventas.createIndex('numeroRecibo', 'numeroRecibo', { unique: true });
        ventas.createIndex('fecha', 'fecha', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.DETALLE_VENTA)) {
        const detalle = db.createObjectStore(STORES.DETALLE_VENTA, {
          keyPath: 'id',
          autoIncrement: true,
        });
        detalle.createIndex('ventaId', 'ventaId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.CAJAS)) {
        // Turno de caja: se abre con un monto inicial y se cierra al
        // terminar el día, contando el efectivo real en el cajón.
        // { id, usuarioId, fechaApertura, montoInicial,
        //   fechaCierre, montoContado, cerrada }
        const cajas = db.createObjectStore(STORES.CAJAS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        cajas.createIndex('cerrada', 'cerrada', { unique: false });
        cajas.createIndex('fechaApertura', 'fechaApertura', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.GASTOS)) {
        // Movimientos de caja fuera de una venta: egresos (compra de
        // insumos, pago a repartidor) o ingresos de otra índole (aporte de
        // capital, cobro de algo externo, etc.)
        // { id, fecha, usuarioId, cajaId, descripcion, monto, tipo }
        // tipo: 'gasto' | 'ingreso' — los registros viejos sin este campo
        // se tratan como 'gasto' (así se guardaban antes de este cambio).
        const gastos = db.createObjectStore(STORES.GASTOS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        gastos.createIndex('fecha', 'fecha', { unique: false });
        gastos.createIndex('cajaId', 'cajaId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.CLIENTES)) {
        // Cliente opcional para asociar a una venta (mostrador o domicilio).
        // { id, nombre, telefono, telefonoAlterno, direccion, notas, creadoEn }
        const clientes = db.createObjectStore(STORES.CLIENTES, {
          keyPath: 'id',
          autoIncrement: true,
        });
        clientes.createIndex('nombre', 'nombre', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.BANCOS)) {
        // Bancos para pagos con tarjeta o depósito/transferencia. { id, nombre }
        const bancos = db.createObjectStore(STORES.BANCOS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        bancos.createIndex('nombre', 'nombre', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.AJUSTES)) {
        // Datos del negocio configurables. Un solo registro (id 1):
        // { id: 1, telefonoNegocio, direccionNegocio }
        db.createObjectStore(STORES.AJUSTES, { keyPath: 'id' });
      }

      // v8: 'porCobrar' (valor 1 solo mientras la venta está sin pagar; al cobrarla
      // se borra el campo y sale del índice). Las claves booleanas no se pueden indexar.
      // v7: índices para NO leer todas las ventas en cada pantalla (la app
      // acumula años de datos). Se agregan también a bases ya existentes.
      const tx = event.target.transaction;
      const ventasStore = tx.objectStore(STORES.VENTAS);
      // v9: quién recibió / cobró (reportes por persona), fecha de entrega,
      // teléfono de cliente y prenda vendida.
      ['cajaId', 'estado', 'clienteId', 'usuarioId', 'porCobrar', 'recibidoPorId', 'cobradoPorId', 'fechaEntrega'].forEach((campo) => {
        if (!ventasStore.indexNames.contains(campo)) ventasStore.createIndex(campo, campo, { unique: false });
      });
      const clientesStore = tx.objectStore(STORES.CLIENTES);
      if (!clientesStore.indexNames.contains('telefono')) clientesStore.createIndex('telefono', 'telefono', { unique: false });
      const detalleStore = tx.objectStore(STORES.DETALLE_VENTA);
      if (!detalleStore.indexNames.contains('productoId')) detalleStore.createIndex('productoId', 'productoId', { unique: false });
    };

    request.onsuccess = (event) => {
      const conexion = event.target.result;
      // Si otra pestaña abre una versión nueva de la base, esta suelta la suya.
      conexion.onversionchange = () => { conexion.close(); dbPromise = null; };
      conexion.onclose = () => { dbPromise = null; };
      resolve(conexion);
    };

    request.onerror = (event) => {
      // Si falla, se limpia la promesa cacheada: de lo contrario, un fallo
      // pasajero (ej. el usuario negó el permiso una vez) dejaría a la app
      // rechazando la conexión para siempre, incluso en intentos futuros.
      dbPromise = null;
      reject(event.target.error);
    };
  });

  return dbPromise;
}

function promesaDeRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const DB = {
  STORES,

  agregar(storeName, objeto) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.add(objeto);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    });
  },

  // Venta y sus prendas en UNA transacción: se guarda todo o nada (si la tablet
  // se apaga a medias no queda un pedido vacío). El número de recibo se toma
  // dentro de la misma transacción, así nunca se repite.
  registrarVenta(venta, lineas) {
    return abrirDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.VENTAS, STORES.DETALLE_VENTA], 'readwrite');
      const ventas = tx.objectStore(STORES.VENTAS);
      const detalle = tx.objectStore(STORES.DETALLE_VENTA);
      let resultado = null;
      tx.oncomplete = () => resolve(resultado);
      tx.onabort = () => reject(tx.error || new Error('No se pudo guardar la venta.'));
      ventas.index('numeroRecibo').openKeyCursor(null, 'prev').onsuccess = (e) => {
        const numeroRecibo = ((e.target.result && e.target.result.key) || 0) + 1;
        ventas.add({ ...venta, numeroRecibo }).onsuccess = (ev) => {
          resultado = { ventaId: ev.target.result, numeroRecibo };
          lineas.forEach((l) => detalle.add({ ...l, ventaId: resultado.ventaId }));
        };
      };
    }));
  },

  actualizar(storeName, objeto) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.put(objeto);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    });
  },

  eliminar(storeName, id) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    });
  },

  obtenerPorId(storeName, id) {
    return abrirDB().then((db) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      return promesaDeRequest(store.get(id));
    });
  },

  obtenerTodos(storeName) {
    return abrirDB().then((db) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      return promesaDeRequest(store.getAll());
    });
  },

  obtenerPorIndice(storeName, indexName, valor) {
    return abrirDB().then((db) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const index = store.index(indexName);
      return promesaDeRequest(index.getAll(valor));
    });
  },

  obtenerUnoPorIndice(storeName, indexName, valor) {
    return abrirDB().then((db) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const index = store.index(indexName);
      return promesaDeRequest(index.get(valor));
    });
  },

  // Mayor clave de un índice (o null si el store está vacío) sin cargar los
  // registros: un cursor hacia atrás se detiene en la primera clave.
  ultimaClaveDeIndice(storeName, indexName) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).index(indexName).openKeyCursor(null, 'prev');
        req.onsuccess = () => resolve(req.result ? req.result.key : null);
        req.onerror = () => reject(req.error);
      });
    });
  },

  // Menor clave de un índice (o null si el store está vacío).
  primeraClaveDeIndice(storeName, indexName) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const req = db.transaction(storeName, 'readonly').objectStore(storeName).index(indexName).openKeyCursor(null, 'next');
        req.onsuccess = () => resolve(req.result ? req.result.key : null);
        req.onerror = () => reject(req.error);
      });
    });
  },

  // Reemplaza el contenido de varios almacenes en UNA sola transacción:
  // o se aplica todo o no se toca nada (si algo falla, IndexedDB revierte la
  // transacción completa). Los registros deben venir ya listos: no se puede
  // hacer ningún await dentro, o la transacción se cierra sola.
  reemplazarTodo(registrosPorStore) {
    const nombres = Object.keys(registrosPorStore);
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(nombres, 'readwrite');
        let causa = null;
        tx.oncomplete = () => resolve();
        tx.onerror = (evento) => {
          causa = evento.target && evento.target.error;
        };
        tx.onabort = () => reject(causa || tx.error || new Error('La transacción fue cancelada.'));
        try {
          for (const nombre of nombres) {
            const store = tx.objectStore(nombre);
            store.clear();
            for (const registro of registrosPorStore[nombre]) store.put(registro);
          }
        } catch (err) {
          causa = err;
          try {
            tx.abort();
          } catch (e) {
            reject(err);
          }
        }
      });
    });
  },

  // Registros cuyo índice está entre desde y hasta (ambos incluidos).
  obtenerRangoIndice(storeName, indexName, desde, hasta) {
    return abrirDB().then((db) => {
      const index = db.transaction(storeName, 'readonly').objectStore(storeName).index(indexName);
      return promesaDeRequest(index.getAll(IDBKeyRange.bound(desde, hasta)));
    });
  },

  // Los últimos `n` registros según un índice (el más reciente primero),
  // saltando `saltar`. Lee solo lo necesario con un cursor hacia atrás.
  ultimosPorIndice(storeName, indexName, n, saltar = 0) {
    return abrirDB().then((db) => {
      return new Promise((resolve, reject) => {
        const resultado = [];
        let saltados = 0;
        const req = db.transaction(storeName, 'readonly').objectStore(storeName).index(indexName).openCursor(null, 'prev');
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor || resultado.length >= n) return resolve(resultado);
          if (saltados < saltar) {
            saltados += 1;
            cursor.advance(1);
            return;
          }
          resultado.push(cursor.value);
          cursor.continue();
        };
        req.onerror = () => reject(req.error);
      });
    });
  },

  // Cuántos registros tienen ese valor en el índice, sin leerlos.
  contarPorIndice(storeName, indexName, valor) {
    return abrirDB().then((db) => {
      const index = db.transaction(storeName, 'readonly').objectStore(storeName).index(indexName);
      return promesaDeRequest(index.count(IDBKeyRange.only(valor)));
    });
  },

  contar(storeName) {
    return abrirDB().then((db) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      return promesaDeRequest(store.count());
    });
  },
};

window.DB = DB;
