const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildClientSearchPlan,
} = require("../lib/clients/clientSearchValidation.js");

const {
  matchesClientSearch,
  canIncludeClientInSearch,
  searchClientsPage,
  CLIENT_SEARCH_BATCH_SIZE,
  MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS,
} = require("../lib/clients/clientSearchRepository.js");

const {
  createSearchPatient,
  createSearchPatients,
  createClientSearchFirestore,
} = require("./helpers/clientSearchFirestoreMock.cjs");

const INVALID = {
  code: "invalid-argument",
};

const DENIED = {
  code: "permission-denied",
};

const PATIENT =
  createSearchPatient();

function createInput(overrides = {}) {

  return {

    plan: buildClientSearchPlan("maria"),

    role: "owner",

    pageSize: 20,

    afterDocumentId: null,

    ...overrides,
  };
}

async function search(
  mock,
  overrides = {}
) {

  return searchClientsPage(

    mock.centerRef,

    createInput(overrides)
  );
}

// ==================================================
// 1. NOMBRE Y APELLIDOS - 16 PRUEBAS
// ==================================================

for (const [query, expected] of [

  ["mar", true],

  ["MARÍA", true],

  ["garcia", true],

  ["lopez", true],

  ["gar mar", true],

  ["lopez maria", true],

  ["mar gar lop", true],

  ["maria maria", true],

  ["mar perez", false],

  ["rcia", false],

  ["jose", false],

  ["garcia martinez", false],

]) {

  test(`Coincidencia por nombre: ${query}`, () => {

    assert.equal(

      matchesClientSearch(

        PATIENT,

        buildClientSearchPlan(query)
      ),

      expected
    );
  });
}

test("Encuentra pacientes de alta rapida", () => {

  assert.equal(

    matchesClientSearch(

      { name: "José" },

      buildClientSearchPlan("jose")
    ),

    true
  );
});

test("Comprueba terminos de un caracter", () => {

  assert.equal(

    matchesClientSearch(

      {
        name: "Ana",
        surname: "O'Connor",
      },

      buildClientSearchPlan("o connor")
    ),

    true
  );
});

test("Rechaza un termino de un caracter no coincidente", () => {

  assert.equal(

    matchesClientSearch(

      {
        name: "Ana",
        surname: "O'Connor",
      },

      buildClientSearchPlan("z connor")
    ),

    false
  );
});

test("No confia en indices antiguos incorrectos", () => {

  assert.equal(

    matchesClientSearch(

      {
        name: "Pedro",

        search: {
          prefixes: ["maria"],
        },
      },

      buildClientSearchPlan("maria")
    ),

    false
  );
});

// ==================================================
// 2. TELEFONOS - 12 PRUEBAS
// ==================================================

for (const [phone, query, expected] of [

  ["666123456", "66", true],

  ["666123456", "666123", true],

  ["666123456", "+34 666123", true],

  ["666123456", "0034 666123", true],

  ["+34 666123456", "666123", true],

  ["0034666123456", "666123", true],

  ["666-123-456", "666123", true],

  ["666123456", "123456", false],

  ["666123456", "777123", false],

  ["", "666123", false],

  ["+44 7700900123", "+44 7700", true],

  [null, "666123", false],

]) {

  test(`Coincidencia telefonica: ${phone} / ${query}`, () => {

    assert.equal(

      matchesClientSearch(

        { phone },

        buildClientSearchPlan(query)
      ),

      expected
    );
  });
}

// ==================================================
// 3. VISIBILIDAD - 14 PRUEBAS
// ==================================================

const visibilityCases = [

  ["Owner real", "owner", PATIENT, true],

  ["Owner test", "owner",
    { ...PATIENT, isTest: true }, true],

  ["Developer real", "developer",
    PATIENT, false],

  ["Developer test", "developer",
    { ...PATIENT, isTest: true }, true],

  ["Eliminado", "owner",
    { ...PATIENT, deleted: true }, false],

  ["Sin deleted", "owner",
    { ...PATIENT, deleted: undefined }, true],

  ["Deleted incorrecto", "owner",
    { ...PATIENT, deleted: "true" }, false],

  ["Deleted null", "owner",
    { ...PATIENT, deleted: null }, false],

  ["Inactivo", "owner",
    { ...PATIENT, status: "inactive" }, true],

  ["Sin nombre", "owner",
    { ...PATIENT, name: "" }, false],

  ["Nombre incorrecto", "owner",
    { ...PATIENT, name: 123 }, false],

  ["Alta rapida", "owner",
    { name: "Ana" }, true],

  ["IsTest incorrecto", "developer",
    { ...PATIENT, isTest: "true" }, false],

  ["Documento null", "owner",
    null, false],
];

for (const [
  label,
  role,
  data,
  expected,
] of visibilityCases) {

  test(`Visibilidad: ${label}`, () => {

    assert.equal(

      canIncludeClientInSearch(
        role,
        data
      ),

      expected
    );
  });
}

// ==================================================
// 4. VALIDACION INTERNA - 12 PRUEBAS
// ==================================================

test("Rechaza roles no autorizados antes de consultar", async () => {

  const mock =
    createClientSearchFirestore();

  await assert.rejects(

    () => search(mock, {
      role: "patient",
    }),

    DENIED
  );

  assert.equal(mock.queries.length, 0);
});

for (const pageSize of [0, -1, 51, 1.5, "20"]) {

  test(`Rechaza pageSize: ${pageSize}`, async () => {

    const mock =
      createClientSearchFirestore();

    await assert.rejects(

      () => search(mock, {
        pageSize,
      }),

      INVALID
    );

    assert.equal(mock.queries.length, 0);
  });
}

for (const afterDocumentId of [

  "",

  "patient/other",

  "..",

  "a".repeat(1501),

]) {

  test("Rechaza identificador de continuacion incorrecto", async () => {

    const mock =
      createClientSearchFirestore();

    await assert.rejects(

      () => search(mock, {
        afterDocumentId,
      }),

      INVALID
    );

    assert.equal(mock.queries.length, 0);
  });
}

test("Rechaza plan inexistente", async () => {

  const mock =
    createClientSearchFirestore();

  await assert.rejects(

    () => search(mock, {
      plan: null,
    }),

    INVALID
  );
});

test("Rechaza indices no permitidos", async () => {

  const mock =
    createClientSearchFirestore();

  await assert.rejects(

    () => search(mock, {

      plan: {

        ...buildClientSearchPlan("maria"),

        fieldPath: "clinicalNotes",
      },
    }),

    INVALID
  );

  assert.equal(mock.queries.length, 0);
});

// ==================================================
// 5. CONSULTAS E INDICES - 8 PRUEBAS
// ==================================================

test("Owner consulta el indice de nombres", async () => {

  const mock =
    createClientSearchFirestore({
      patient1: PATIENT,
    });

  const result = await search(mock);

  assert.equal(result.clients.length, 1);

  assert.deepEqual(

    mock.queries[0].filters,

    [{
      field: "search.prefixes",
      operator: "array-contains",
      value: "maria",
    }]
  );
});

test("Developer aplica el filtro isTest en Firestore", async () => {

  const mock =
    createClientSearchFirestore({

      real: PATIENT,

      test: createSearchPatient({
        isTest: true,
      }),
    });

  const result = await search(mock, {
    role: "developer",
  });

  assert.deepEqual(

    result.clients.map(client => client.id),

    ["test"]
  );

  assert.equal(mock.fetchedDocuments, 1);

  assert.deepEqual(

    mock.queries[0].filters,

    [

      {
        field: "isTest",
        operator: "==",
        value: true,
      },

      {
        field: "search.prefixes",
        operator: "array-contains",
        value: "maria",
      },
    ]
  );
});

test("Utiliza el indice telefonico", async () => {

  const mock =
    createClientSearchFirestore({
      patient1: PATIENT,
    });

  const result = await search(mock, {

    plan: buildClientSearchPlan("666123"),
  });

  assert.equal(result.clients.length, 1);

  assert.deepEqual(

    mock.queries[0].filters,

    [{
      field: "search.phonePrefixes",
      operator: "array-contains",
      value: "666123",
    }]
  );
});

test("Utiliza el termino mas largo como filtro", async () => {

  const mock =
    createClientSearchFirestore({
      patient1: PATIENT,
    });

  await search(mock, {

    plan: buildClientSearchPlan("mar garcia"),
  });

  assert.equal(

    mock.queries[0].filters[0].value,

    "garcia"
  );
});

test("Comprueba todos los terminos despues de consultar", async () => {

  const mock =
    createClientSearchFirestore({

      correct: PATIENT,

      incorrect: createSearchPatient({
        surname: "Pérez",
      }),
    });

  const result = await search(mock, {

    plan: buildClientSearchPlan("maria gar"),
  });

  assert.equal(mock.fetchedDocuments, 2);

  assert.deepEqual(

    result.clients.map(client => client.id),

    ["correct"]
  );
});

test("Excluye pacientes eliminados recuperados por el indice", async () => {

  const mock =
    createClientSearchFirestore({

      active: PATIENT,

      deleted: createSearchPatient({
        deleted: true,
      }),
    });

  const result = await search(mock);

  assert.deepEqual(

    result.clients.map(client => client.id),

    ["active"]
  );
});

test("Incluye pacientes inactivos", async () => {

  const mock =
    createClientSearchFirestore({

      inactive: createSearchPatient({
        status: "inactive",
      }),
    });

  const result = await search(mock);

  assert.equal(

    result.clients[0].status,

    "inactive"
  );
});

test("No devuelve campos internos", async () => {

  const mock =
    createClientSearchFirestore({

      patient1: {

        ...PATIENT,

        clinicalNotes: "private-data",

        userId: "private-user",

        linking: {
          codeHash: "private-hash",
        },
      },
    });

  const result = await search(mock);

  const patient = result.clients[0];

  for (const field of [

    "clinicalNotes",

    "userId",

    "linking",

    "search",

  ]) {

    assert.equal(

      Object.hasOwn(patient, field),

      false
    );
  }
});

// ==================================================
// 6. PAGINACION - 10 PRUEBAS
// ==================================================

test("Devuelve resultado vacio cuando no existen candidatos", async () => {

  const mock =
    createClientSearchFirestore();

  const result = await search(mock);

  assert.deepEqual(result, {

    clients: [],

    lastDocumentId: null,

    hasMore: false,

    scanLimitReached: false,

    scannedDocuments: 0,

    fetchedDocuments: 0,
  });
});

test("Devuelve todos los pacientes si caben en una pagina", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(10)
    );

  const result = await search(mock);

  assert.equal(result.clients.length, 10);

  assert.equal(result.hasMore, false);

  assert.equal(
    result.lastDocumentId,
    "patient-0010"
  );
});

test("Respeta el tamano de pagina", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(30)
    );

  const result = await search(mock);

  assert.equal(result.clients.length, 20);

  assert.equal(result.hasMore, true);

  assert.equal(result.scannedDocuments, 20);

  assert.equal(result.fetchedDocuments, 30);

  assert.equal(
    result.lastDocumentId,
    "patient-0020"
  );
});

test("Continua desde el ultimo documento examinado", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(30)
    );

  const first = await search(mock);

  const second = await search(mock, {

    afterDocumentId: first.lastDocumentId,
  });

  assert.equal(second.clients.length, 10);

  assert.equal(
    second.clients[0].id,
    "patient-0021"
  );

  assert.equal(second.hasMore, false);
});

test("Pagina 125 pacientes sin duplicados ni perdidas", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(125)
    );

  const ids = [];

  let cursor = null;

  let hasMore = true;

  let pages = 0;

  while (hasMore) {

    assert.ok(++pages <= 10);

    const result = await search(mock, {

      afterDocumentId: cursor,
    });

    ids.push(

      ...result.clients.map(
        client => client.id
      )
    );

    cursor = result.lastDocumentId;

    hasMore = result.hasMore;
  }

  assert.equal(ids.length, 125);

  assert.equal(new Set(ids).size, 125);

  assert.equal(ids[0], "patient-0001");

  assert.equal(ids.at(-1), "patient-0125");
});

test("Gestiona un bloque exacto de 50 documentos", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(50)
    );

  const first = await search(mock, {
    pageSize: 50,
  });

  assert.equal(first.clients.length, 50);

  assert.equal(first.hasMore, true);

  const second = await search(mock, {

    pageSize: 50,

    afterDocumentId: first.lastDocumentId,
  });

  assert.equal(second.clients.length, 0);

  assert.equal(second.hasMore, false);
});

test("Continua buscando si los primeros documentos no coinciden", async () => {

  const mock =
    createClientSearchFirestore({

      ...createSearchPatients(60, {
        surname: "Pérez",
      }),

      "patient-0061": PATIENT,
    });

  const result = await search(mock, {

    plan: buildClientSearchPlan("maria gar"),
  });

  assert.equal(result.clients.length, 1);

  assert.equal(result.scannedDocuments, 61);

  assert.equal(mock.queries.length, 2);

  assert.equal(result.hasMore, false);
});

test("El cursor avanza aunque existan pacientes eliminados", async () => {

  const mock =
    createClientSearchFirestore({

      "patient-0001": PATIENT,

      "patient-0002": createSearchPatient({
        deleted: true,
      }),

      "patient-0003": PATIENT,
    });

  const first = await search(mock, {
    pageSize: 1,
  });

  const second = await search(mock, {

    pageSize: 1,

    afterDocumentId: first.lastDocumentId,
  });

  assert.equal(
    second.clients[0].id,
    "patient-0003"
  );

  assert.equal(second.scannedDocuments, 2);

  assert.equal(
    second.lastDocumentId,
    "patient-0003"
  );
});

test("Permite continuar aunque el documento cursor desaparezca", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(3)
    );

  const first = await search(mock, {
    pageSize: 1,
  });

  mock.documents.delete(
    first.lastDocumentId
  );

  const second = await search(mock, {

    pageSize: 1,

    afterDocumentId: first.lastDocumentId,
  });

  assert.equal(
    second.clients[0].id,
    "patient-0002"
  );
});

test("Mantiene una ordenacion estable por identificador", async () => {

  const mock =
    createClientSearchFirestore({

      "patient-003": PATIENT,

      "patient-001": PATIENT,

      "patient-002": PATIENT,
    });

  const result = await search(mock);

  assert.deepEqual(

    result.clients.map(client => client.id),

    [
      "patient-001",
      "patient-002",
      "patient-003",
    ]
  );
});

// ==================================================
// 7. LIMITES Y ERRORES - 8 PRUEBAS
// ==================================================

test("Utiliza bloques de 50 documentos", async () => {

  assert.equal(
    CLIENT_SEARCH_BATCH_SIZE,
    50
  );

  const mock =
    createClientSearchFirestore(
      createSearchPatients(100)
    );

  await search(mock);

  assert.equal(mock.queries[0].limit, 50);
});

test("No recupera mas de 250 documentos por peticion", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(500, {
        surname: "Pérez",
      })
    );

  const result = await search(mock, {

    plan: buildClientSearchPlan("maria gar"),
  });

  assert.equal(
    MAX_CLIENT_SEARCH_SCANNED_DOCUMENTS,
    250
  );

  assert.equal(result.fetchedDocuments, 250);

  assert.equal(result.scannedDocuments, 250);

  assert.equal(mock.queries.length, 5);

  assert.equal(result.clients.length, 0);

  assert.equal(result.hasMore, true);

  assert.equal(result.scanLimitReached, true);
});

test("Permite encontrar pacientes despues del limite de lectura", async () => {

  const mock =
    createClientSearchFirestore({

      ...createSearchPatients(250, {
        surname: "Pérez",
      }),

      "patient-0251": PATIENT,
    });

  const plan =
    buildClientSearchPlan("maria gar");

  const first = await search(mock, {
    plan,
  });

  assert.equal(first.clients.length, 0);

  assert.equal(first.hasMore, true);

  const second = await search(mock, {

    plan,

    afterDocumentId: first.lastDocumentId,
  });

  assert.equal(second.clients.length, 1);

  assert.equal(
    second.clients[0].id,
    "patient-0251"
  );

  assert.equal(second.hasMore, false);
});

test("Devuelve coincidencias parciales si alcanza el limite", async () => {

  const mock =
    createClientSearchFirestore({

      ...createSearchPatients(300, {
        surname: "Pérez",
      }),

      "patient-0001": PATIENT,
    });

  const result = await search(mock, {

    plan: buildClientSearchPlan("maria gar"),
  });

  assert.equal(result.clients.length, 1);

  assert.equal(result.hasMore, true);

  assert.equal(result.scanLimitReached, true);

  assert.equal(result.fetchedDocuments, 250);
});

test("No marca limite alcanzado si se agotan los candidatos", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(249, {
        surname: "Pérez",
      })
    );

  const result = await search(mock, {

    plan: buildClientSearchPlan("maria gar"),
  });

  assert.equal(result.fetchedDocuments, 249);

  assert.equal(result.hasMore, false);

  assert.equal(result.scanLimitReached, false);
});

test("No confunde una pagina completa con el limite de escaneo", async () => {

  const mock =
    createClientSearchFirestore(
      createSearchPatients(300)
    );

  const result = await search(mock);

  assert.equal(result.clients.length, 20);

  assert.equal(result.fetchedDocuments, 50);

  assert.equal(result.scanLimitReached, false);
});

test("Propaga errores de Firestore sin devolver resultados falsos", async () => {

  const mock =
    createClientSearchFirestore(

      { patient1: PATIENT },

      { failAtQuery: 1 }
    );

  await assert.rejects(

    () => search(mock),

    /SIMULATED_FIRESTORE_ERROR/
  );
});

test("Propaga errores producidos durante la paginacion interna", async () => {

  const mock =
    createClientSearchFirestore(

      createSearchPatients(100, {
        surname: "Pérez",
      }),

      { failAtQuery: 2 }
    );

  await assert.rejects(

    () => search(mock, {

      plan: buildClientSearchPlan("maria gar"),
    }),

    /SIMULATED_FIRESTORE_ERROR/
  );

  assert.equal(mock.queries.length, 2);
});
