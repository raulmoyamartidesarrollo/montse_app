const test = require("node:test");
const assert = require("node:assert/strict");

const {
  Timestamp,
} = require("firebase-admin/firestore");

const {
  serializeCenterClient,
} = require("../lib/clients/clientSerializer.js");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const PATIENT_ID = "patient-test";

const BASE_CLIENT = Object.freeze({

  name: "María",

  surname: "García López",

  phone: "666123456",

  email: "paciente@example.com",

  status: "active",

  isTest: false,

  deleted: false,
});

const EXPECTED_KEYS = [

  "id",

  "name",

  "surname",

  "phone",

  "email",

  "status",

  "isTest",

  "deleted",

  "linkingStatus",

  "linkedAt",
];

const LINKED_DATE =
  "2026-12-01T10:00:00.000Z";

const LINKED_TIMESTAMP =
  Timestamp.fromDate(
    new Date(LINKED_DATE)
  );

function serialize(data) {

  return serializeCenterClient(
    PATIENT_ID,
    data
  );
}

// ==================================================
// 1. ESTRUCTURA Y COMPATIBILIDAD - 8 PRUEBAS
// ==================================================

test("Serializa un paciente completo", () => {

  assert.deepEqual(

    serialize(BASE_CLIENT),

    {

      id: PATIENT_ID,

      ...BASE_CLIENT,

      linkingStatus: "none",

      linkedAt: null,
    }
  );
});

test("Devuelve exactamente los campos publicos", () => {

  assert.deepEqual(

    Object.keys(
      serialize(BASE_CLIENT)
    ).sort(),

    [...EXPECTED_KEYS].sort()
  );
});

test("Conserva el identificador del documento", () => {

  assert.equal(

    serializeCenterClient(
      "patient-123",
      BASE_CLIENT
    ).id,

    "patient-123"
  );
});

test("No utiliza un identificador almacenado en el documento", () => {

  const result = serialize({

    ...BASE_CLIENT,

    id: "incorrect-id",
  });

  assert.equal(
    result.id,
    PATIENT_ID
  );
});

test("Admite pacientes con solo nombre", () => {

  const result = serialize({
    name: "José",
  });

  assert.deepEqual(result, {

    id: PATIENT_ID,

    name: "José",

    surname: "",

    phone: "",

    email: "",

    status: "active",

    isTest: false,

    deleted: false,

    linkingStatus: "none",

    linkedAt: null,
  });
});

test("Admite pacientes sin telefono", () => {

  const result = serialize({

    ...BASE_CLIENT,

    phone: undefined,
  });

  assert.equal(result.phone, "");
});

test("Admite pacientes sin email", () => {

  const result = serialize({

    ...BASE_CLIENT,

    email: undefined,
  });

  assert.equal(result.email, "");
});

test("Admite documentos vacios", () => {

  const result = serialize({});

  assert.equal(result.name, "");

  assert.equal(result.surname, "");

  assert.equal(result.phone, "");

  assert.equal(result.email, "");

  assert.equal(
    result.linkingStatus,
    "none"
  );
});

// ==================================================
// 2. NORMALIZACION DE CAMPOS - 8 PRUEBAS
// ==================================================

for (const [field, value] of [

  ["name", 123],

  ["surname", []],

  ["phone", null],

  ["email", {}],

]) {

  test(`Normaliza campo incorrecto: ${field}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      [field]: value,
    });

    assert.equal(
      result[field],
      ""
    );
  });
}

for (const [label, value] of [

  ["null", null],

  ["undefined", undefined],

  ["array", []],

  ["texto", "invalid-document"],

]) {

  test(`Controla documento incorrecto: ${label}`, () => {

    const result = serialize(value);

    assert.equal(result.id, PATIENT_ID);

    assert.equal(result.name, "");

    assert.equal(result.surname, "");

    assert.equal(result.phone, "");

    assert.equal(result.email, "");

    assert.equal(result.linkedAt, null);
  });
}

// ==================================================
// 3. ESTADOS DEL PACIENTE - 10 PRUEBAS
// ==================================================

for (const [status, expected] of [

  ["active", "active"],

  ["inactive", "inactive"],

  [undefined, "active"],

  [null, "active"],

  ["unknown", "active"],

]) {

  test(`Serializa estado: ${String(status)}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      status,
    });

    assert.equal(
      result.status,
      expected
    );
  });
}

for (const [isTest, expected] of [

  [true, true],

  [false, false],

  ["true", false],

]) {

  test(`Serializa isTest: ${JSON.stringify(isTest)}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      isTest,
    });

    assert.equal(
      result.isTest,
      expected
    );
  });
}

test("Conserva pacientes eliminados logicamente", () => {

  const result = serialize({

    ...BASE_CLIENT,

    deleted: true,
  });

  assert.equal(
    result.deleted,
    true
  );
});

test("No interpreta un texto como indicador de eliminacion", () => {

  const result = serialize({

    ...BASE_CLIENT,

    deleted: "true",
  });

  assert.equal(
    result.deleted,
    false
  );
});

// ==================================================
// 4. ESTADOS DE VINCULACION - 12 PRUEBAS
// ==================================================

const linkingCases = [

  [
    "Cuenta vinculada",
    {
      userId: "auth-user",
    },
    "linked",
  ],

  [
    "Cuenta vinculada con estado pending",
    {
      userId: "auth-user",
      linking: {
        status: "pending",
        codeHash: "private-hash",
      },
    },
    "linked",
  ],

  [
    "Codigo pendiente",
    {
      linking: {
        status: "pending",
        codeHash: "private-hash",
      },
    },
    "pending",
  ],

  [
    "Codigo pendiente sin cuenta",
    {
      userId: null,
      linking: {
        status: "pending",
        codeHash: "private-hash",
      },
    },
    "pending",
  ],

  [
    "Estado pending sin hash",
    {
      linking: {
        status: "pending",
      },
    },
    "none",
  ],

  [
    "Hash incorrecto",
    {
      linking: {
        status: "pending",
        codeHash: 123,
      },
    },
    "none",
  ],

  [
    "Estado linked sin cuenta",
    {
      linking: {
        status: "linked",
      },
    },
    "none",
  ],

  [
    "Estado expired",
    {
      linking: {
        status: "expired",
        codeHash: "private-hash",
      },
    },
    "none",
  ],

  [
    "Identificador de cuenta vacio",
    {
      userId: "",
    },
    "none",
  ],

  [
    "Identificador de cuenta numerico",
    {
      userId: 123,
    },
    "none",
  ],

  [
    "Vinculacion null",
    {
      linking: null,
    },
    "none",
  ],

  [
    "Vinculacion almacenada como texto",
    {
      linking: "invalid",
    },
    "none",
  ],
];

for (const [
  label,
  fields,
  expected,
] of linkingCases) {

  test(`Estado de vinculacion: ${label}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      ...fields,
    });

    assert.equal(
      result.linkingStatus,
      expected
    );
  });
}

// ==================================================
// 5. FECHAS DE VINCULACION - 8 PRUEBAS
// ==================================================

test("Convierte Timestamp de vinculacion a ISO", () => {

  const result = serialize({

    ...BASE_CLIENT,

    userId: "auth-user",

    linking: {
      usedAt: LINKED_TIMESTAMP,
    },
  });

  assert.equal(
    result.linkedAt,
    LINKED_DATE
  );
});

test("No devuelve fecha si no existe cuenta vinculada", () => {

  const result = serialize({

    ...BASE_CLIENT,

    linking: {
      usedAt: LINKED_TIMESTAMP,
    },
  });

  assert.equal(
    result.linkedAt,
    null
  );
});

test("No devuelve fecha para una vinculacion pendiente", () => {

  const result = serialize({

    ...BASE_CLIENT,

    linking: {
      status: "pending",
      codeHash: "private-hash",
      usedAt: LINKED_TIMESTAMP,
    },
  });

  assert.equal(
    result.linkedAt,
    null
  );
});

for (const [label, usedAt] of [

  ["null", null],

  ["undefined", undefined],

  ["texto ISO", LINKED_DATE],

  ["numero", 123456789],

  ["objeto Date", new Date(LINKED_DATE)],

]) {

  test(`Rechaza fecha no Timestamp: ${label}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      userId: "auth-user",

      linking: {
        usedAt,
      },
    });

    assert.equal(
      result.linkedAt,
      null
    );

    assert.equal(
      result.linkingStatus,
      "linked"
    );
  });
}

// ==================================================
// 6. PRIVACIDAD - 8 PRUEBAS
// ==================================================

for (const [field, value] of [

  ["userId", "private-auth-user"],

  ["clinicalNotes", "private-clinical-notes"],

  ["medicalHistory", "private-medical-history"],

  ["search", {
    version: 1,
    prefixes: ["ma", "mar"],
  }],

  ["createdBy", "private-creator"],

  ["updatedBy", "private-editor"],

]) {

  test(`No expone campo interno: ${field}`, () => {

    const result = serialize({

      ...BASE_CLIENT,

      [field]: value,
    });

    assert.equal(

      Object.hasOwn(result, field),

      false
    );
  });
}

test("No expone codigos ni hashes de vinculacion", () => {

  const result = serialize({

    ...BASE_CLIENT,

    linking: {

      status: "pending",

      code: "SECRET-CODE",

      codeHash: "SECRET-HASH",

      usedBy: "SECRET-UID",
    },
  });

  const json = JSON.stringify(result);

  assert.equal(
    Object.hasOwn(result, "linking"),
    false
  );

  assert.equal(
    json.includes("SECRET-CODE"),
    false
  );

  assert.equal(
    json.includes("SECRET-HASH"),
    false
  );

  assert.equal(
    json.includes("SECRET-UID"),
    false
  );

  assert.equal(
    result.linkingStatus,
    "pending"
  );
});

test("No expone campos futuros desconocidos", () => {

  const result = serialize({

    ...BASE_CLIENT,

    futurePrivateField: {

      secret: "private-value",
    },

    internalMetadata: {

      token: "private-token",
    },
  });

  assert.deepEqual(

    Object.keys(result).sort(),

    [...EXPECTED_KEYS].sort()
  );

  assert.equal(

    JSON.stringify(result)
      .includes("private-value"),

    false
  );

  assert.equal(

    JSON.stringify(result)
      .includes("private-token"),

    false
  );
});

// ==================================================
// 7. INMUTABILIDAD Y CONSISTENCIA - 6 PRUEBAS
// ==================================================

test("No modifica el documento original", () => {

  const input = {
    ...BASE_CLIENT,
  };

  const original = {
    ...input,
  };

  serialize(input);

  assert.deepEqual(
    input,
    original
  );
});

test("Admite documentos congelados", () => {

  assert.doesNotThrow(
    () => serialize(BASE_CLIENT)
  );
});

test("No modifica objetos internos de vinculacion", () => {

  const linking = Object.freeze({

    status: "pending",

    codeHash: "private-hash",
  });

  const input = Object.freeze({

    ...BASE_CLIENT,

    linking,
  });

  serialize(input);

  assert.deepEqual(linking, {

    status: "pending",

    codeHash: "private-hash",
  });
});

test("Dos serializaciones producen el mismo resultado", () => {

  assert.deepEqual(

    serialize(BASE_CLIENT),

    serialize(BASE_CLIENT)
  );
});

test("Devuelve objetos independientes", () => {

  const first =
    serialize(BASE_CLIENT);

  const second =
    serialize(BASE_CLIENT);

  assert.notEqual(
    first,
    second
  );

  first.name = "Modified";

  assert.equal(
    second.name,
    BASE_CLIENT.name
  );

  assert.equal(
    BASE_CLIENT.name,
    "María"
  );
});

test("El resultado puede convertirse a JSON sin perder campos", () => {

  const result = serialize({

    ...BASE_CLIENT,

    userId: "auth-user",

    linking: {
      usedAt: LINKED_TIMESTAMP,
    },
  });

  assert.deepEqual(

    JSON.parse(
      JSON.stringify(result)
    ),

    result
  );
});
