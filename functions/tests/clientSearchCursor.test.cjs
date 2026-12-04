const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createHmac,
} = require("node:crypto");

const {
  encodeClientSearchCursor,
  decodeClientSearchCursor,
  CLIENT_SEARCH_CURSOR_VERSION,
  CLIENT_SEARCH_CURSOR_TTL_MS,
  CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES,
} = require("../lib/clients/clientSearchCursor.js");

const {
  buildClientSearchPlan,
  validateClientSearchInput,
  MAX_CLIENT_SEARCH_CURSOR_LENGTH,
} = require("../lib/clients/clientSearchValidation.js");

// ==================================================
// CONFIGURACION DE PRUEBA
// ==================================================

const SECRET =
  "test-only-secret-not-for-production-123456";

const OTHER_SECRET =
  "different-test-secret-not-production-987654";

const NOW =
  Date.parse("2026-12-04T10:00:00Z");

const DOCUMENT_ID =
  "patient-0020";

const INVALID = {
  code: "invalid-argument",
};

const INTERNAL = {
  code: "internal",
};

const CONTEXT = {

  uid: "owner-test",

  centerId: "montse-main",

  role: "owner",

  plan: buildClientSearchPlan(
    "María García"
  ),
};

function encode(
  documentId = DOCUMENT_ID,
  context = CONTEXT,
  secret = SECRET,
  now = NOW
) {

  return encodeClientSearchCursor(

    documentId,

    context,

    secret,

    now
  );
}

function decode(
  cursor,
  context = CONTEXT,
  secret = SECRET,
  now = NOW
) {

  return decodeClientSearchCursor(

    cursor,

    context,

    secret,

    now
  );
}

function readPayload(cursor) {

  const raw =
    Buffer.from(cursor, "base64url");

  const separator =
    raw.indexOf(46);

  const encodedPayload =
    raw
      .subarray(0, separator)
      .toString("ascii");

  return JSON.parse(

    Buffer.from(
      encodedPayload,
      "base64url"
    ).toString("utf8")
  );
}

// Genera cursores firmados con contenido alterado
// para probar la validacion interna del payload.
//
// Solo se utiliza la clave ficticia de pruebas.

function signPayload(payload) {

  const encodedPayload =
    Buffer.from(

      JSON.stringify(payload),

      "utf8"

    ).toString("base64url");

  const signature =
    createHmac("sha256", SECRET)

      .update(
        "client-search-cursor:",
        "utf8"
      )

      .update(
        encodedPayload,
        "utf8"
      )

      .digest();

  return Buffer.concat([

    Buffer.from(
      encodedPayload,
      "ascii"
    ),

    Buffer.from("."),

    signature,

  ]).toString("base64url");
}

// ==================================================
// 1. GENERACION Y COMPATIBILIDAD - 8 PRUEBAS
// ==================================================

test("Genera y recupera un cursor valido", () => {

  assert.equal(

    decode(encode()),

    DOCUMENT_ID
  );
});

test("Genera cursores compatibles con Base64URL", () => {

  assert.match(

    encode(),

    /^[A-Za-z0-9_-]+$/
  );
});

test("El cursor es compatible con el validador", () => {

  const cursor = encode();

  const result =
    validateClientSearchInput({

      query: "María García",

      cursor,
    });

  assert.equal(
    result.cursor,
    cursor
  );
});

test("Permite cambiar el tamano de pagina", () => {

  const cursor = encode();

  for (const pageSize of [1, 20, 50]) {

    const result =
      validateClientSearchInput({

        query: "María García",

        cursor,

        pageSize,
      });

    assert.equal(

      decode(result.cursor),

      DOCUMENT_ID
    );
  }
});

test("Generacion determinista con los mismos datos", () => {

  assert.equal(

    encode(),

    encode()
  );
});

test("Genera cursores diferentes para documentos diferentes", () => {

  assert.notEqual(

    encode("patient-0001"),

    encode("patient-0002")
  );
});

test("Admite identificadores automaticos de Firestore", () => {

  const id =
    "AbCdEfGhIjKlMnOpQrSt";

  assert.equal(

    decode(encode(id)),

    id
  );
});

test("Admite identificadores Unicode", () => {

  const id =
    "paciente-maría-001";

  assert.equal(

    decode(encode(id)),

    id
  );
});

// ==================================================
// 2. CONTEXTO DE AUTORIZACION - 10 PRUEBAS
// ==================================================

for (const query of [

  "MARÍA GARCÍA",

  "maria garcia",

  "  María    García  ",

]) {

  test(`Admite consulta equivalente: ${query}`, () => {

    const context = {

      ...CONTEXT,

      plan: buildClientSearchPlan(query),
    };

    assert.equal(

      decode(encode(), context),

      DOCUMENT_ID
    );
  });
}

const invalidContexts = [

  [
    "Usuario diferente",
    {
      ...CONTEXT,
      uid: "other-user",
    },
  ],

  [
    "Centro diferente",
    {
      ...CONTEXT,
      centerId: "other-center",
    },
  ],

  [
    "Rol diferente",
    {
      ...CONTEXT,
      role: "developer",
    },
  ],

  [
    "Nombre diferente",
    {
      ...CONTEXT,
      plan: buildClientSearchPlan("Pedro"),
    },
  ],

  [
    "Consulta telefonica",
    {
      ...CONTEXT,
      plan: buildClientSearchPlan("666123"),
    },
  ],

  [
    "Termino adicional",
    {
      ...CONTEXT,
      plan: buildClientSearchPlan(
        "María García López"
      ),
    },
  ],

  [
    "Orden diferente de terminos",
    {
      ...CONTEXT,
      plan: buildClientSearchPlan(
        "García María"
      ),
    },
  ],
];

for (const [
  label,
  context,
] of invalidContexts) {

  test(`Rechaza contexto: ${label}`, () => {

    assert.throws(

      () => decode(
        encode(),
        context
      ),

      INVALID
    );
  });
}

// ==================================================
// 3. FIRMA Y MANIPULACION - 8 PRUEBAS
// ==================================================

test("Rechaza una clave diferente", () => {

  assert.throws(

    () => decode(

      encode(),

      CONTEXT,

      OTHER_SECRET
    ),

    INVALID
  );
});

test("Rechaza manipulacion de la firma", () => {

  const raw =
    Buffer.from(
      encode(),
      "base64url"
    );

  raw[raw.length - 1] ^= 1;

  assert.throws(

    () => decode(
      raw.toString("base64url")
    ),

    INVALID
  );
});

test("Rechaza manipulacion del payload", () => {

  const raw =
    Buffer.from(
      encode(),
      "base64url"
    );

  raw[0] ^= 1;

  assert.throws(

    () => decode(
      raw.toString("base64url")
    ),

    INVALID
  );
});

test("Rechaza firma truncada", () => {

  const raw =
    Buffer.from(
      encode(),
      "base64url"
    );

  const modified =
    raw.subarray(
      0,
      raw.length - 1
    );

  assert.throws(

    () => decode(
      modified.toString("base64url")
    ),

    INVALID
  );
});

test("Rechaza firma ampliada", () => {

  const raw =
    Buffer.from(
      encode(),
      "base64url"
    );

  const modified =
    Buffer.concat([

      raw,

      Buffer.from([0]),
    ]);

  assert.throws(

    () => decode(
      modified.toString("base64url")
    ),

    INVALID
  );
});

test("Rechaza version de cursor desconocida", () => {

  const payload =
    readPayload(encode());

  payload.v = 999;

  assert.throws(

    () => decode(
      signPayload(payload)
    ),

    INVALID
  );
});

test("Rechaza campos adicionales aunque la firma sea valida", () => {

  const payload =
    readPayload(encode());

  payload.extra = true;

  assert.throws(

    () => decode(
      signPayload(payload)
    ),

    INVALID
  );
});

test("Rechaza payload incompleto aunque este firmado", () => {

  const payload =
    readPayload(encode());

  delete payload.c;

  assert.throws(

    () => decode(
      signPayload(payload)
    ),

    INVALID
  );
});

// ==================================================
// 4. CADUCIDAD Y FECHAS - 8 PRUEBAS
// ==================================================

test("Caducidad configurada en 30 minutos", () => {

  assert.equal(

    CLIENT_SEARCH_CURSOR_TTL_MS,

    30 * 60 * 1000
  );
});

test("Admite cursor en el instante de emision", () => {

  assert.equal(

    decode(encode()),

    DOCUMENT_ID
  );
});

test("Admite cursor un milisegundo antes de caducar", () => {

  assert.equal(

    decode(

      encode(),

      CONTEXT,

      SECRET,

      NOW +
        CLIENT_SEARCH_CURSOR_TTL_MS - 1
    ),

    DOCUMENT_ID
  );
});

test("Rechaza cursor en el instante de caducidad", () => {

  assert.throws(

    () => decode(

      encode(),

      CONTEXT,

      SECRET,

      NOW +
        CLIENT_SEARCH_CURSOR_TTL_MS
    ),

    INVALID
  );
});

test("Rechaza cursor caducado", () => {

  assert.throws(

    () => decode(

      encode(),

      CONTEXT,

      SECRET,

      NOW +
        CLIENT_SEARCH_CURSOR_TTL_MS + 1
    ),

    INVALID
  );
});

test("Rechaza cursor emitido en el futuro", () => {

  assert.throws(

    () => decode(

      encode(),

      CONTEXT,

      SECRET,

      NOW - 1
    ),

    INVALID
  );
});

test("Rechaza una duracion manipulada", () => {

  const payload =
    readPayload(encode());

  payload.exp += 1000;

  assert.throws(

    () => decode(
      signPayload(payload)
    ),

    INVALID
  );
});

test("Rechaza fechas almacenadas como texto", () => {

  const payload =
    readPayload(encode());

  payload.iat =
    String(payload.iat);

  assert.throws(

    () => decode(
      signPayload(payload)
    ),

    INVALID
  );
});

// ==================================================
// 5. FORMATOS INCORRECTOS - 12 PRUEBAS
// ==================================================

for (const [label, cursor] of [

  ["Vacio", ""],

  ["Null", null],

  ["Undefined", undefined],

  ["Numerico", 123],

  ["Objeto", {}],

  ["Array", []],

  ["Espacios", "   "],

  ["Slash", "abc/123"],

  ["Padding", "abc="],

  ["Sin estructura", "abcdef"],

  ["Base64 no canonico", "AB"],

  [
    "Longitud excesiva",
    "a".repeat(
      MAX_CLIENT_SEARCH_CURSOR_LENGTH + 1
    ),
  ],

]) {

  test(`Rechaza formato: ${label}`, () => {

    assert.throws(

      () => decode(cursor),

      INVALID
    );
  });
}

// ==================================================
// 6. CONFIGURACION INTERNA - 8 PRUEBAS
// ==================================================

test("Requiere un secreto de al menos 32 bytes", () => {

  assert.equal(

    CLIENT_SEARCH_CURSOR_MIN_SECRET_BYTES,

    32
  );

  assert.throws(

    () => encode(

      DOCUMENT_ID,

      CONTEXT,

      "short-secret"
    ),

    INTERNAL
  );
});

test("Rechaza configuracion sin usuario", () => {

  assert.throws(

    () => encode(

      DOCUMENT_ID,

      {
        ...CONTEXT,
        uid: "",
      }
    ),

    INTERNAL
  );
});

test("Rechaza configuracion sin centro", () => {

  assert.throws(

    () => encode(

      DOCUMENT_ID,

      {
        ...CONTEXT,
        centerId: "",
      }
    ),

    INTERNAL
  );
});

test("Rechaza roles no autorizados", () => {

  assert.throws(

    () => encode(

      DOCUMENT_ID,

      {
        ...CONTEXT,
        role: "patient",
      }
    ),

    INTERNAL
  );
});

test("Rechaza identificadores con rutas", () => {

  assert.throws(

    () => encode("patient/other"),

    INTERNAL
  );
});

test("Rechaza identificadores reservados", () => {

  for (const id of [

    ".",

    "..",

    "__reserved__",

  ]) {

    assert.throws(

      () => encode(id),

      INTERNAL
    );
  }
});

test("Controla identificadores excesivamente largos", () => {

  assert.throws(

    () => encode(
      "a".repeat(1501)
    ),

    INTERNAL
  );

  // Un identificador valido de 1500 bytes
  // debe poder utilizarse como cursor.

  const documentId = "a".repeat(1500);

  const cursor = encode(documentId);

  assert.equal(
    decode(cursor),
    documentId
  );
});

test("Rechaza reloj interno incorrecto", () => {

  for (const now of [

    -1,

    1.5,

    NaN,

    Infinity,

    Number.MAX_SAFE_INTEGER,

  ]) {

    assert.throws(

      () => encode(

        DOCUMENT_ID,

        CONTEXT,

        SECRET,

        now
      ),

      INTERNAL
    );
  }
});

// ==================================================
// 7. PRIVACIDAD - 6 PRUEBAS
// ==================================================

test("El payload solo contiene los campos previstos", () => {

  const payload =
    readPayload(encode());

  assert.deepEqual(

    Object.keys(payload).sort(),

    ["c", "d", "exp", "iat", "v"]
  );
});

test("No contiene el nombre buscado en texto claro", () => {

  const json =
    JSON.stringify(
      readPayload(encode())
    );

  assert.equal(
    json.includes("maria"),
    false
  );

  assert.equal(
    json.includes("garcia"),
    false
  );
});

test("No contiene el telefono buscado en texto claro", () => {

  const context = {

    ...CONTEXT,

    plan: buildClientSearchPlan(
      "666123456"
    ),
  };

  const payload =
    readPayload(

      encode(
        DOCUMENT_ID,
        context
      )
    );

  assert.equal(

    JSON.stringify(payload)
      .includes("666123456"),

    false
  );
});

test("No contiene el UID en texto claro", () => {

  assert.equal(

    JSON.stringify(
      readPayload(encode())
    ).includes(CONTEXT.uid),

    false
  );
});

test("No contiene el centro ni la clave secreta", () => {

  const json =
    JSON.stringify(
      readPayload(encode())
    );

  assert.equal(

    json.includes(CONTEXT.centerId),

    false
  );

  assert.equal(

    json.includes(SECRET),

    false
  );
});

test("Contiene version, posicion y fechas correctas", () => {

  const payload =
    readPayload(encode());

  assert.equal(

    payload.v,

    CLIENT_SEARCH_CURSOR_VERSION
  );

  assert.equal(
    payload.d,
    DOCUMENT_ID
  );

  assert.equal(
    payload.iat,
    NOW
  );

  assert.equal(

    payload.exp,

    NOW +
      CLIENT_SEARCH_CURSOR_TTL_MS
  );

  assert.match(

    payload.c,

    /^[A-Za-z0-9_-]{43}$/
  );
});
