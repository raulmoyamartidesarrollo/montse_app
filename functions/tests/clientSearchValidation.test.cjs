const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateClientSearchInput,
  buildClientSearchPlan,
  MAX_CLIENT_SEARCH_CURSOR_LENGTH,
  MAX_CLIENT_SEARCH_TOKENS,
} = require("../lib/clients/clientSearchValidation.js");

const {
  MIN_CLIENT_SEARCH_LENGTH,
  MAX_CLIENT_SEARCH_LENGTH,
  DEFAULT_CLIENT_SEARCH_PAGE_SIZE,
  MAX_CLIENT_SEARCH_PAGE_SIZE,
} = require("../lib/clients/clientSearchNormalization.js");

const INVALID = {
  code: "invalid-argument",
};

// ==================================================
// 1. VALIDACION DE ENTRADA - 16 PRUEBAS
// ==================================================

test("Valida una busqueda correcta", () => {

  assert.deepEqual(
    validateClientSearchInput({
      query: "María",
    }),
    {
      query: "María",
      pageSize: 20,
      cursor: null,
    }
  );
});

test("Elimina espacios exteriores", () => {

  const result = validateClientSearchInput({
    query: "  María García  ",
  });

  assert.equal(
    result.query,
    "María García"
  );
});

test("No modifica la entrada original", () => {

  const input = Object.freeze({
    query: "  María  ",
    pageSize: 30,
    cursor: null,
  });

  validateClientSearchInput(input);

  assert.equal(input.query, "  María  ");
});

test("Conserva las mayusculas de la entrada", () => {

  const result = validateClientSearchInput({
    query: "MARÍA",
  });

  assert.equal(result.query, "MARÍA");
});

const invalidInputs = [

  ["Entrada null", null],

  ["Entrada undefined", undefined],

  ["Entrada array", []],

  ["Entrada numerica", 123],

  ["Entrada de texto", "María"],

  ["Objeto sin query", {}],

  ["Query numerica", { query: 123 }],

  ["Query null", { query: null }],

  ["Query array", { query: ["María"] }],

  ["Campo centerId no permitido", {
    query: "María",
    centerId: "other-center",
  }],

  ["Campo isTest no permitido", {
    query: "María",
    isTest: false,
  }],

  ["Campo role no permitido", {
    query: "María",
    role: "owner",
  }],
];

for (const [label, input] of invalidInputs) {

  test(`Rechaza entrada invalida: ${label}`, () => {

    assert.throws(
      () => validateClientSearchInput(input),
      INVALID
    );
  });
}

// ==================================================
// 2. PAGINACION - 10 PRUEBAS
// ==================================================

test("Utiliza 20 resultados por defecto", () => {

  const result = validateClientSearchInput({
    query: "María",
  });

  assert.equal(
    result.pageSize,
    DEFAULT_CLIENT_SEARCH_PAGE_SIZE
  );
});

for (const pageSize of [1, 25, 50]) {

  test(`Admite pageSize ${pageSize}`, () => {

    const result = validateClientSearchInput({
      query: "María",
      pageSize,
    });

    assert.equal(result.pageSize, pageSize);
  });
}

for (const [label, pageSize] of [

  ["cero", 0],

  ["negativo", -1],

  ["superior al maximo", 51],

  ["decimal", 1.5],

  ["texto", "20"],

  ["null", null],

]) {

  test(`Rechaza pageSize ${label}`, () => {

    assert.throws(

      () => validateClientSearchInput({
        query: "María",
        pageSize,
      }),

      INVALID
    );
  });
}

// ==================================================
// 3. CURSORES - 12 PRUEBAS
// ==================================================

test("Cursor por defecto es null", () => {

  const result = validateClientSearchInput({
    query: "María",
  });

  assert.equal(result.cursor, null);
});

test("Admite cursor null explicito", () => {

  const result = validateClientSearchInput({
    query: "María",
    cursor: null,
  });

  assert.equal(result.cursor, null);
});

test("Admite caracteres base64url", () => {

  const cursor = "abcABC123_-";

  const result = validateClientSearchInput({
    query: "María",
    cursor,
  });

  assert.equal(result.cursor, cursor);
});

test("Admite cursor de longitud maxima", () => {

  const cursor =
    "a".repeat(MAX_CLIENT_SEARCH_CURSOR_LENGTH);

  const result = validateClientSearchInput({
    query: "María",
    cursor,
  });

  assert.equal(result.cursor, cursor);
});

for (const [label, cursor] of [

  ["vacio", ""],

  ["espacios", "   "],

  ["numerico", 123],

  ["objeto", {}],

  ["array", []],

  ["caracter slash", "abc/123"],

  ["caracter igual", "abc="],

  ["demasiado largo",
    "a".repeat(MAX_CLIENT_SEARCH_CURSOR_LENGTH + 1)],

]) {

  test(`Rechaza cursor ${label}`, () => {

    assert.throws(

      () => validateClientSearchInput({
        query: "María",
        cursor,
      }),

      INVALID
    );
  });
}

// ==================================================
// 4. BUSQUEDA POR NOMBRE - 16 PRUEBAS
// ==================================================

const nameCases = [

  ["María", "maria", ["maria"], "maria"],

  ["MARÍA", "maria", ["maria"], "maria"],

  ["García López",
    "garcia lopez",
    ["garcia", "lopez"],
    "garcia"],

  ["María García",
    "maria garcia",
    ["maria", "garcia"],
    "garcia"],

  ["García María",
    "garcia maria",
    ["garcia", "maria"],
    "garcia"],

  ["gar mar",
    "gar mar",
    ["gar", "mar"],
    "gar"],

  ["José Luis",
    "jose luis",
    ["jose", "luis"],
    "jose"],

  ["Ana-María",
    "ana maria",
    ["ana", "maria"],
    "maria"],

  ["O'Connor",
    "o connor",
    ["o", "connor"],
    "connor"],

  ["María de la Cruz",
    "maria de la cruz",
    ["maria", "de", "la", "cruz"],
    "maria"],

  ["  María    García  ",
    "maria garcia",
    ["maria", "garcia"],
    "garcia"],

  ["María María",
    "maria maria",
    ["maria"],
    "maria"],

  ["Muñoz",
    "munoz",
    ["munoz"],
    "munoz"],

  ["François",
    "francois",
    ["francois"],
    "francois"],

  ["a María",
    "a maria",
    ["a", "maria"],
    "maria"],

  ["María123",
    "maria123",
    ["maria123"],
    "maria123"],
];

for (const [
  query,
  normalizedQuery,
  tokens,
  anchor,
] of nameCases) {

  test(`Interpreta nombre: ${query}`, () => {

    assert.deepEqual(

      buildClientSearchPlan(query),

      {
        type: "name",
        normalizedQuery,
        tokens,
        anchor,
        fieldPath: "search.prefixes",
      }
    );
  });
}

// ==================================================
// 5. BUSQUEDA TELEFONICA - 12 PRUEBAS
// ==================================================

const phoneCases = [

  ["66", "66"],

  ["666123", "666123"],

  ["666123456", "666123456"],

  ["666 123 456", "666123456"],

  ["666-123-456", "666123456"],

  ["(666) 123 456", "666123456"],

  ["+34 666123456", "34666123456"],

  ["0034 666123456", "0034666123456"],

  ["(+34) 666 123", "34666123"],

  ["  666123  ", "666123"],

  ["+44 7700", "447700"],

  ["+1 (202) 555", "1202555"],
];

for (const [query, expected] of phoneCases) {

  test(`Interpreta telefono: ${query}`, () => {

    assert.deepEqual(

      buildClientSearchPlan(query),

      {
        type: "phone",
        normalizedQuery: expected,
        tokens: [expected],
        anchor: expected,
        fieldPath: "search.phonePrefixes",
      }
    );
  });
}

// ==================================================
// 6. LIMITES Y CASOS ESPECIALES - 10 PRUEBAS
// ==================================================

for (const query of [

  "",

  "   ",

  "M",

  "6",

  "--",

  "a b",

]) {

  test(`Rechaza consulta insuficiente: ${JSON.stringify(query)}`, () => {

    assert.throws(

      () => validateClientSearchInput({
        query,
      }),

      INVALID
    );
  });
}

test("Admite consulta de longitud maxima", () => {

  const query =
    "a".repeat(MAX_CLIENT_SEARCH_LENGTH);

  const result =
    validateClientSearchInput({ query });

  assert.equal(result.query, query);
});

test("Rechaza consulta superior a longitud maxima", () => {

  const query =
    "a".repeat(MAX_CLIENT_SEARCH_LENGTH + 1);

  assert.throws(

    () => validateClientSearchInput({
      query,
    }),

    INVALID
  );
});

test("Rechaza exceso de terminos diferentes", () => {

  const query = Array.from(

    {
      length: MAX_CLIENT_SEARCH_TOKENS + 1,
    },

    (_, index) => `a${index}`

  ).join(" ");

  assert.throws(

    () => buildClientSearchPlan(query),

    INVALID
  );
});

test("Cuenta caracteres Unicode y no unidades UTF16", () => {

  const query = "𐐨a";

  assert.equal(
    Array.from(query).length,
    MIN_CLIENT_SEARCH_LENGTH
  );

  assert.equal(query.length, 3);

  const result =
    buildClientSearchPlan(query);

  assert.equal(result.anchor, query);
});
