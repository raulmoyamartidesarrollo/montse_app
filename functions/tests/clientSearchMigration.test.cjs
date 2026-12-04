const test = require("node:test");
const assert = require("node:assert/strict");

const {
  evaluateClientSearchMigration,
} = require("../lib/clients/clientSearchMigration.js");

const {
  buildClientSearchIndexData,
} = require("../lib/clients/clientSearchData.js");

const {
  CLIENT_SEARCH_VERSION,
} = require("../lib/clients/clientSearchNormalization.js");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const BASE_CLIENT = Object.freeze({
  name: "María",
  surname: "García López",
  phone: "+34 666 123 456",
  email: "paciente@example.com",
  status: "active",
  isTest: false,
  deleted: false,
});

function correctSearch() {
  return buildClientSearchIndexData(BASE_CLIENT);
}

function assertUpdate(input, reason) {
  const result =
    evaluateClientSearchMigration(input);

  assert.equal(result.action, "update");
  assert.equal(result.reason, reason);
  assert.equal(
    result.search.version,
    CLIENT_SEARCH_VERSION
  );

  return result.search;
}

function assertSkip(input, reason) {
  assert.deepEqual(
    evaluateClientSearchMigration(input),
    {
      action: "skip",
      reason,
    }
  );
}

// ==================================================
// 1. PACIENTES SIN INDICE - 8 PRUEBAS
// ==================================================

test("Genera el indice de un paciente antiguo", () => {
  const search = assertUpdate(
    BASE_CLIENT,
    "missing"
  );

  assert.deepEqual(
    search,
    correctSearch()
  );
});

test("Genera el indice cuando search es null", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: null,
  }, "missing");
});

test("Genera el indice cuando search es undefined", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: undefined,
  }, "missing");
});

test("Admite pacientes registrados solo con nombre", () => {
  const search = assertUpdate({
    name: "José",
  }, "missing");

  assert.equal(search.fullName, "jose");
  assert.deepEqual(search.phonePrefixes, []);
});

test("Admite pacientes sin apellidos", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    surname: "",
  }, "missing");

  assert.equal(search.fullName, "maria");
});

test("Admite pacientes sin telefono", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    phone: "",
  }, "missing");

  assert.equal(search.phone, "");
  assert.deepEqual(search.phonePrefixes, []);
});

test("Admite apellidos almacenados como null", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    surname: null,
  }, "missing");

  assert.equal(search.fullName, "maria");
});

test("Admite telefonos almacenados como null", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    phone: null,
  }, "missing");

  assert.equal(search.phone, "");
});

// ==================================================
// 2. VERSIONES DEL INDICE - 6 PRUEBAS
// ==================================================

test("Omite un indice completamente actualizado", () => {
  assertSkip({
    ...BASE_CLIENT,
    search: correctSearch(),
  }, "up-to-date");
});

test("Actualiza un indice de version cero", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      version: 0,
    },
  }, "outdated");
});

test("Actualiza un indice con version negativa", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      version: -1,
    },
  }, "outdated");
});

test("Conserva una version futura", () => {
  assertSkip({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      version: CLIENT_SEARCH_VERSION + 1,
    },
  }, "future-version");
});

test("Conserva una version futura desconocida", () => {
  assertSkip({
    ...BASE_CLIENT,
    search: {
      version: 999,
      futureField: true,
    },
  }, "future-version");
});

test("Reconstruye una version almacenada como texto", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      version: "1",
    },
  }, "inconsistent");
});

// ==================================================
// 3. INCONSISTENCIAS - 10 PRUEBAS
// ==================================================

test("Detecta un nombre modificado", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    name: "Carmen",
    search: correctSearch(),
  }, "inconsistent");

  assert.equal(
    search.fullName,
    "carmen garcia lopez"
  );

  assert.equal(
    search.prefixes.includes("maria"),
    false
  );
});

test("Detecta apellidos modificados", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    surname: "Martí Pérez",
    search: correctSearch(),
  }, "inconsistent");

  assert.equal(
    search.fullName,
    "maria marti perez"
  );
});

test("Detecta un telefono modificado", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    phone: "777123456",
    search: correctSearch(),
  }, "inconsistent");

  assert.equal(search.phone, "777123456");

  assert.equal(
    search.phonePrefixes.includes("666123456"),
    false
  );
});

test("Detecta un telefono eliminado", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    phone: "",
    search: correctSearch(),
  }, "inconsistent");

  assert.deepEqual(search.phonePrefixes, []);
});

test("Detecta tokens incompletos", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      tokens: ["maria"],
    },
  }, "inconsistent");
});

test("Detecta prefijos de nombre incompletos", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      prefixes: [],
    },
  }, "inconsistent");
});

test("Detecta prefijos telefonicos incompletos", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      phonePrefixes: [],
    },
  }, "inconsistent");
});

test("Reconstruye un indice vacio", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: {},
  }, "inconsistent");
});

test("Reconstruye un indice almacenado como texto", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: "invalid-search",
  }, "inconsistent");
});

test("Reconstruye un indice almacenado como array", () => {
  assertUpdate({
    ...BASE_CLIENT,
    search: [],
  }, "inconsistent");
});

// ==================================================
// 4. DOCUMENTOS INVALIDOS - 15 PRUEBAS
// ==================================================

const invalidCases = [
  ["Documento null", null],

  ["Documento undefined", undefined],

  ["Documento array", []],

  ["Documento de texto", "invalid"],

  ["Documento numerico", 123],

  ["Documento sin nombre", {}],

  ["Nombre vacio", {
    name: "",
  }],

  ["Nombre con espacios", {
    name: "   ",
  }],

  ["Nombre con signos aislados", {
    name: "---",
  }],

  ["Nombre numerico", {
    name: 123,
  }],

  ["Nombre demasiado largo", {
    name: "a".repeat(101),
  }],

  ["Apellidos demasiado largos", {
    name: "María",
    surname: "a".repeat(151),
  }],

  ["Apellidos de tipo incorrecto", {
    name: "María",
    surname: [],
  }],

  ["Telefono demasiado largo", {
    name: "María",
    phone: "6".repeat(31),
  }],

  ["Telefono de tipo incorrecto", {
    name: "María",
    phone: 666123456,
  }],
];

for (const [label, input] of invalidCases) {
  test(`Omite documento invalido: ${label}`, () => {
    assertSkip(input, "invalid-client");
  });
}

// ==================================================
// 5. CONSERVACION DE DATOS - 8 PRUEBAS
// ==================================================

test("No modifica el documento original", () => {
  const original = {
    ...BASE_CLIENT,
  };

  const before = structuredClone(original);

  evaluateClientSearchMigration(original);

  assert.deepEqual(original, before);
});

test("Admite documentos congelados", () => {
  assertUpdate(BASE_CLIENT, "missing");
});

test("No modifica el indice existente", () => {
  const search = correctSearch();

  search.tokens = ["maria"];

  const before = structuredClone(search);

  evaluateClientSearchMigration({
    ...BASE_CLIENT,
    search,
  });

  assert.deepEqual(search, before);
});

test("Admite pacientes inactivos", () => {
  assertUpdate({
    ...BASE_CLIENT,
    status: "inactive",
  }, "missing");
});

test("Admite pacientes eliminados logicamente", () => {
  assertUpdate({
    ...BASE_CLIENT,
    deleted: true,
  }, "missing");
});

test("Admite pacientes de prueba", () => {
  assertUpdate({
    ...BASE_CLIENT,
    isTest: true,
  }, "missing");
});

test("No incorpora informacion clinica ni de vinculacion", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    clinicalNotes: "informacion privada",
    userId: "private-user",
    linking: {
      codeHash: "private-hash",
    },
  }, "missing");

  assert.deepEqual(
    Object.keys(search).sort(),
    [
      "version",
      "fullName",
      "phone",
      "tokens",
      "prefixes",
      "phonePrefixes",
    ].sort()
  );
});

test("No devuelve el documento completo del paciente", () => {
  const result =
    evaluateClientSearchMigration(BASE_CLIENT);

  assert.deepEqual(
    Object.keys(result).sort(),
    ["action", "reason", "search"].sort()
  );
});

// ==================================================
// 6. IDEMPOTENCIA - 5 PRUEBAS
// ==================================================

test("Una segunda migracion no necesita cambios", () => {
  const search = assertUpdate(
    BASE_CLIENT,
    "missing"
  );

  assertSkip({
    ...BASE_CLIENT,
    search,
  }, "up-to-date");
});

test("Una tercera migracion tampoco necesita cambios", () => {
  const search = assertUpdate(
    BASE_CLIENT,
    "missing"
  );

  const migrated = {
    ...BASE_CLIENT,
    search,
  };

  for (let i = 0; i < 3; i++) {
    assertSkip(
      migrated,
      "up-to-date"
    );
  }
});

test("La reparacion de un indice incorrecto es idempotente", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    search: {},
  }, "inconsistent");

  assertSkip({
    ...BASE_CLIENT,
    search,
  }, "up-to-date");
});

test("La migracion de un paciente incompleto es idempotente", () => {
  const patient = {
    name: "José",
  };

  const search = assertUpdate(
    patient,
    "missing"
  );

  assertSkip({
    ...patient,
    search,
  }, "up-to-date");
});

test("La actualizacion de version es idempotente", () => {
  const search = assertUpdate({
    ...BASE_CLIENT,
    search: {
      ...correctSearch(),
      version: 0,
    },
  }, "outdated");

  assertSkip({
    ...BASE_CLIENT,
    search,
  }, "up-to-date");
});
