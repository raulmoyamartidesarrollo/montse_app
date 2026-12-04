const test = require("node:test");
const assert = require("node:assert/strict");

const {
  encodeClientSearchCursor,
  decodeClientSearchCursor,
  CLIENT_SEARCH_CURSOR_TTL_MS,
  CLIENT_SEARCH_CURSOR_VERSION,
} = require("../lib/clients/clientSearchCursor.js");

const {
  buildClientSearchPlan,
  validateClientSearchInput,
  MAX_CLIENT_SEARCH_CURSOR_LENGTH,
} = require("../lib/clients/clientSearchValidation.js");

// ==================================================
// CONFIGURACION
// ==================================================

const SECRET =
  "test-only-cursor-limits-secret-123456789";

const NOW = 1800000000000;

const CONTEXT = {

  uid: "owner-test",

  centerId: "montse-main",

  role: "owner",

  plan: buildClientSearchPlan(
    "Maria Garcia"
  ),
};

const INTERNAL = {
  code: "internal",
};

const INVALID = {
  code: "invalid-argument",
};

function encode(
  id,
  now = NOW
) {

  return encodeClientSearchCursor(
    id,
    CONTEXT,
    SECRET,
    now
  );
}

function decode(
  cursor,
  now = NOW
) {

  return decodeClientSearchCursor(
    cursor,
    CONTEXT,
    SECRET,
    now
  );
}

function assertRoundTrip(id) {

  const cursor = encode(id);

  assert.ok(
    cursor.length <=
      MAX_CLIENT_SEARCH_CURSOR_LENGTH
  );

  assert.match(
    cursor,
    /^[A-Za-z0-9_-]+$/
  );

  assert.equal(
    decode(cursor),
    id
  );

  const validated =
    validateClientSearchInput({

      query: "Maria Garcia",

      cursor,
    });

  assert.equal(
    validated.cursor,
    cursor
  );

  return cursor;
}

// ==================================================
// 1. CONFIGURACION - 3 PRUEBAS
// ==================================================

test("Limite defensivo de 16384 caracteres", () => {

  assert.equal(
    MAX_CLIENT_SEARCH_CURSOR_LENGTH,
    16384
  );
});

test("Mantiene la version del cursor", () => {

  assert.equal(
    CLIENT_SEARCH_CURSOR_VERSION,
    1
  );
});

test("Mantiene la caducidad de 30 minutos", () => {

  assert.equal(
    CLIENT_SEARCH_CURSOR_TTL_MS,
    30 * 60 * 1000
  );
});

// ==================================================
// 2. IDENTIFICADORES ASCII - 5 PRUEBAS
// ==================================================

for (const length of [

  1,

  20,

  500,

  1499,

  1500,

]) {

  test(`Admite identificador ASCII de ${length} bytes`, () => {

    const id =
      "a".repeat(length);

    assert.equal(
      Buffer.byteLength(id, "utf8"),
      length
    );

    assertRoundTrip(id);
  });
}

// ==================================================
// 3. IDENTIFICADORES UNICODE - 5 PRUEBAS
// ==================================================

for (const [label, id] of [

  [
    "Acentos",
    "á".repeat(750),
  ],

  [
    "Caracteres asiaticos",
    "漢".repeat(500),
  ],

  [
    "Emoji",
    "😀".repeat(375),
  ],

  [
    "Unicode mixto",
    "á漢😀".repeat(166) + "abcdef",
  ],

  [
    "Caracteres combinados",
    "a\u0301".repeat(500),
  ],

]) {

  test(`Admite Unicode: ${label}`, () => {

    assert.equal(
      Buffer.byteLength(id, "utf8"),
      1500
    );

    assertRoundTrip(id);
  });
}

// ==================================================
// 4. ESCAPADO JSON - 6 PRUEBAS
// ==================================================

for (const [label, id] of [

  [
    "Comillas",
    '"'.repeat(1500),
  ],

  [
    "Barras invertidas",
    "\\".repeat(1500),
  ],

  [
    "Tabuladores",
    "\t".repeat(1500),
  ],

  [
    "Saltos de linea",
    "\n".repeat(1500),
  ],

  [
    "Caracteres de control",
    "\u0001".repeat(1500),
  ],

  [
    "Escapado mixto",
    '"\\\u0001'.repeat(500),
  ],

]) {

  test(`Gestiona escapado JSON: ${label}`, () => {

    assert.equal(
      Buffer.byteLength(id, "utf8"),
      1500
    );

    const cursor =
      assertRoundTrip(id);

    console.log(
      `Cursor ${label}: ${cursor.length} caracteres`
    );
  });
}

// ==================================================
// 5. IDENTIFICADORES INVALIDOS - 8 PRUEBAS
// ==================================================

for (const [label, id] of [

  [
    "ASCII excesivo",
    "a".repeat(1501),
  ],

  [
    "Unicode excesivo",
    "á".repeat(751),
  ],

  [
    "Emoji excesivo",
    "😀".repeat(376),
  ],

  [
    "Vacio",
    "",
  ],

  [
    "Ruta",
    "patients/patient",
  ],

  [
    "Punto",
    ".",
  ],

  [
    "Doble punto",
    "..",
  ],

  [
    "Reservado",
    "__reserved__",
  ],

]) {

  test(`Rechaza identificador: ${label}`, () => {

    assert.throws(
      () => encode(id),
      INTERNAL
    );
  });
}

// ==================================================
// 6. SEGURIDAD Y COMPATIBILIDAD - 6 PRUEBAS
// ==================================================

test("Rechaza cursor superior al limite", () => {

  const cursor =
    "a".repeat(
      MAX_CLIENT_SEARCH_CURSOR_LENGTH + 1
    );

  assert.throws(
    () => decode(cursor),
    INVALID
  );
});

test("El validador rechaza cursores superiores al limite", () => {

  assert.throws(

    () => validateClientSearchInput({

      query: "Maria Garcia",

      cursor: "a".repeat(
        MAX_CLIENT_SEARCH_CURSOR_LENGTH + 1
      ),
    }),

    INVALID
  );
});

test("Rechaza manipulacion de un cursor largo", () => {

  const cursor =
    encode(
      "a".repeat(1500)
    );

  const raw =
    Buffer.from(cursor, "base64url");

  raw[raw.length - 1] ^= 1;

  assert.throws(

    () => decode(
      raw.toString("base64url")
    ),

    INVALID
  );
});

test("Rechaza cursor largo caducado", () => {

  const cursor =
    encode(
      "a".repeat(1500)
    );

  assert.throws(

    () => decode(
      cursor,
      NOW + CLIENT_SEARCH_CURSOR_TTL_MS
    ),

    INVALID
  );
});

test("Mantiene cursores cortos compatibles", () => {

  const cursor =
    assertRoundTrip(
      "patient-0001"
    );

  assert.ok(
    cursor.length < 2048
  );
});

test("Admite un cursor largo en el limite temporal seguro", () => {

  const id =
    "\u0001".repeat(1500);

  const now =
    Number.MAX_SAFE_INTEGER -
    CLIENT_SEARCH_CURSOR_TTL_MS;

  const cursor =
    encode(id, now);

  assert.ok(
    cursor.length <=
      MAX_CLIENT_SEARCH_CURSOR_LENGTH
  );

  assert.equal(
    decode(cursor, now),
    id
  );
});
