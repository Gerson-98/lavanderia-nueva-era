/**
 * datos-iniciales.js — Catálogo de servicios y datos del negocio que se cargan
 * UNA sola vez, al crear la cuenta de administración (primer arranque).
 * No borra ni reemplaza nada: si ya hay productos, no los toca.
 * Precios de la lista de la lavandería (editables en Productos).
 */
const Inicial = (() => {
  // [nombre, categoría, precio lavado, precio secado, extras]
  // Ropa: el precio es por DOCENA; media docena = la mitad; por pieza = precioPieza.
  const CATALOGO = [
    ['Ropa mixta', 'Ropa', 30, 30, { porDocena: true, precioPieza: 5, precioPiezaSecado: 5 }],
    ['Camisas', 'Ropa', 20, 20, { porDocena: true, precioPieza: 3.5, precioPiezaSecado: 3.5 }],
    ['Pantalones', 'Ropa', 30, 30, { porDocena: true, precioPieza: 5, precioPiezaSecado: 5 }],
    ['Ropa blanca', 'Ropa', 30, 30, { porDocena: true, precioPieza: 5, precioPiezaSecado: 5 }],
    ['Ropa de niño (0 a 2 años)', 'Ropa', 15, 15, { porDocena: true, precioPieza: 2.5, precioPiezaSecado: 2.5 }],
    ['Saco / traje (2 piezas)', 'Ropa', 10, 10],
    ['Manteles', 'Ropa', 5, 5],
    ['Mantel grande', 'Ropa', 10, 10],
    ['Toallas', 'Ropa', 5, 5],
    ['Toalla grande', 'Ropa', 10, 10],
    ['Ropa interior (24 piezas)', 'Ropa', 20, 20],
    ['Calcetines (24 piezas)', 'Ropa', 20, 20],
    ['Edredón King', 'Ropa de cama', 30, 30],
    ['Edredón Queen', 'Ropa de cama', 25, 25],
    ['Edredón Matrimonial', 'Ropa de cama', 25, 25],
    ['Edredón Individual', 'Ropa de cama', 20, 20],
    ['Cubrecama King', 'Ropa de cama', 20, 20],
    ['Cubrecama Queen', 'Ropa de cama', 15, 15],
    ['Cubrecama Matrimonial', 'Ropa de cama', 10, 10],
    ['Cubrecama Individual', 'Ropa de cama', 5, 5],
    ['Par de zapatos', 'Zapatos', 10, 10],
  ];

  const NEGOCIO = {
    id: 1,
    telefonoNegocio: '4619 8471 | 4726 3854',
    direccionNegocio: 'A la par de la Iglesia La Luz del Mundo, Calle La Ceiba',
  };

  // Prendas que se agregaron DESPUÉS de que la tienda ya creó su cuenta.
  // Cada versión se aplica una sola vez y solo agrega lo que no exista con
  // ese nombre (nunca cambia precios ni borra nada).
  const NUEVAS_POR_VERSION = {
    2: ['Ropa de niño (0 a 2 años)', 'Saco / traje (2 piezas)'],
  };
  const VERSION_CATALOGO = 2;

  const normalizar = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  async function actualizarCatalogo() {
    const ajustes = (await DB.obtenerPorId(DB.STORES.AJUSTES, 1)) || { ...NEGOCIO };
    const version = ajustes.catalogo || 1;
    if (version >= VERSION_CATALOGO) return;
    const existentes = new Set((await DB.obtenerTodos(DB.STORES.PRODUCTOS)).map((p) => normalizar(p.nombre)));
    const ahora = Date.now();
    for (let v = version + 1; v <= VERSION_CATALOGO; v += 1) {
      for (const nombreNuevo of NUEVAS_POR_VERSION[v] || []) {
        if (existentes.has(normalizar(nombreNuevo))) continue;
        const fila = CATALOGO.find((c) => c[0] === nombreNuevo);
        if (!fila) continue;
        const [nombre, categoria, precio, precioSecado, extra] = fila;
        await DB.agregar(DB.STORES.PRODUCTOS, { nombre, categoria, precio, precioSecado, ...(extra || {}), activo: true, creadoEn: ahora });
      }
    }
    await DB.actualizar(DB.STORES.AJUSTES, { ...ajustes, catalogo: VERSION_CATALOGO });
  }

  async function sembrar() {
    if ((await DB.contar(DB.STORES.PRODUCTOS)) === 0) {
      const ahora = Date.now();
      for (const [nombre, categoria, precio, precioSecado, extra] of CATALOGO) {
        await DB.agregar(DB.STORES.PRODUCTOS, { nombre, categoria, precio, precioSecado, ...(extra || {}), activo: true, creadoEn: ahora });
      }
    }
    if (!(await DB.obtenerPorId(DB.STORES.AJUSTES, 1))) {
      await DB.actualizar(DB.STORES.AJUSTES, { ...NEGOCIO, catalogo: VERSION_CATALOGO });
    }
  }

  return { sembrar, actualizarCatalogo };
})();

window.Inicial = Inicial;
