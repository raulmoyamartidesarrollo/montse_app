const test = require("node:test");
const assert = require("node:assert/strict");

const {
  searchCenterClientsService,
} = require("../lib/clients/clientSearch.js");

const {
  encodeClientSearchCursor,
  CLIENT_SEARCH_CURSOR_TTL_MS,
} = require("../lib/clients/clientSearchCursor.js");

const {
  buildClientSearchPlan,
} = require("../lib/clients/clientSearchValidation.js");

const {
  createSearchPatient,
  createSearchPatients,
  createClientSearchFirestore,
} = require("./helpers/clientSearchFirestoreMock.cjs");

// ==================================================
// CONFIGURACION
// ==================================================

const CENTER_ID = "montse-main";

const OWNER_UID = "owner-test";

const DEVELOPER_UID = "developer-test";

const SECRET =
  "test-only-secret-not-for-production-123456";

const OTHER_SECRET =
  "another-test-secret-not-for-production-987654";

const DENIED = {
  code: "permission-denied",
};

const INVALID = {
  code: "invalid-argument",
};

const INTERNAL = {
  code: "internal",
};

// ==================================================
// ENTORNO DE PRUEBAS
// ==================================================

function createEnvironment(options = {}) {

  const uid =
    options.uid ?? OWNER_UID;

  const mock =
    createClientSearchFirestore(
      options.documents ?? {}
    );

  const reads = {
    user: 0,
    center: 0,
  };

  const userData = {

    centerId: CENTER_ID,

    roles:
      options.roles ?? ["owner"],

    ...options.user,
  };

  const centerData = {

    ownerActivated: true,

    ownerUid: OWNER_UID,

    ...options.center,
  };

  const userRef = {

    path:
      options.userPath ??
      `users/${uid}`,

    async get() {

      reads.user++;

      if (options.userError) {
        throw options.userError;
      }

      return {

        exists:
          options.userExists !== false,

        data() {
          return userData;
        },
      };
    },
  };

  const centerRef = {

    ...mock.centerRef,

    path:
      options.centerPath ??
      `centers/${CENTER_ID}`,

    async get() {

      reads.center++;

      if (options.centerError) {
        throw options.centerError;
      }

      return {

        exists:
          options.centerExists !== false,

        data() {
          return centerData;
        },
      };
    },
  };

  return {

    uid,

    mock,

    reads,

    userData,

    centerData,

    userRef,

    centerRef,

    async search(
      input,
      secret = SECRET
    ) {

      return searchCenterClientsService(

        centerRef,

        userRef,

        uid,

        CENTER_ID,

        input,

        secret
      );
    },
  };
}

function createOwner(documents = {}) {

  return createEnvironment({
    documents,
  });
}

function createDeveloper(documents = {}) {

  return createEnvironment({

    uid: DEVELOPER_UID,

    roles: ["developer"],

    documents,
  });
}

function assertNoPatientQueries(environment) {

  assert.equal(

    environment.mock.queries.length,

    0
  );
}

function patientIds(result) {

  return result.clients.map(
    client => client.id
  );
}

async function collectPages(
  environment,
  query,
  pageSize = 20
) {

  const ids = [];

  let cursor = null;

  let pages = 0;

  let hasMore = true;

  while (hasMore) {

    assert.ok(
      ++pages <= 100,
      "La paginacion no termina"
    );

    const result =
      await environment.search({

        query,

        pageSize,

        cursor,
      });

    ids.push(
      ...patientIds(result)
    );

    hasMore =
      result.pagination.hasMore;

    cursor =
      result.pagination.nextCursor;

    assert.equal(

      typeof cursor === "string",

      hasMore
    );
  }

  return {
    ids,
    pages,
    cursor,
  };
}

// ==================================================
// 1. BUSQUEDA FUNCIONAL - 10 PRUEBAS
// ==================================================

for (const query of [

  "maria",

  "MARÍA",

  "garcia",

  "mar gar",

  "gar mar",

  "  María   García  ",

]) {

  test(`Busqueda por nombre: ${query}`, async () => {

    const environment =
      createOwner({

        maria: createSearchPatient(),

        pedro: createSearchPatient({

          name: "Pedro",

          surname: "Martínez",
        }),
      });

    const result =
      await environment.search({
        query,
      });

    assert.equal(result.success, true);

    assert.deepEqual(
      patientIds(result),
      ["maria"]
    );
  });
}

test("Busca por telefono nacional", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient({

        phone: "666123456",
      }),
    });

  const result =
    await environment.search({

      query: "666123",
    });

  assert.deepEqual(
    patientIds(result),
    ["patient"]
  );
});

test("Busca por telefono con prefijo internacional", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient({

        phone: "666123456",
      }),
    });

  const result =
    await environment.search({

      query: "+34 666123",
    });

  assert.deepEqual(
    patientIds(result),
    ["patient"]
  );
});

test("Busca pacientes creados mediante alta rapida", async () => {

  const environment =
    createOwner({

      ana: createSearchPatient({

        name: "Ana",

        surname: "",

        phone: "",

        email: "",
      }),
    });

  const result =
    await environment.search({

      query: "ana",
    });

  assert.deepEqual(
    patientIds(result),
    ["ana"]
  );

  assert.equal(
    result.clients[0].surname,
    ""
  );

  assert.equal(
    result.clients[0].phone,
    ""
  );
});

test("Devuelve ausencia definitiva de coincidencias", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient(),
    });

  const result =
    await environment.search({

      query: "inexistente",
    });

  assert.deepEqual(
    result.clients,
    []
  );

  assert.deepEqual(
    result.pagination,
    {
      hasMore: false,
      nextCursor: null,
      scanLimitReached: false,
    }
  );
});

// ==================================================
// 2. PERMISOS Y VISIBILIDAD - 12 PRUEBAS
// ==================================================

test("Owner puede consultar pacientes reales y test", async () => {

  const environment =
    createOwner({

      real: createSearchPatient({

        isTest: false,
      }),

      test: createSearchPatient({

        isTest: true,
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    patientIds(result),
    ["real", "test"]
  );
});

test("Developer solo puede consultar pacientes test", async () => {

  const environment =
    createDeveloper({

      real: createSearchPatient({

        isTest: false,
      }),

      test: createSearchPatient({

        isTest: true,
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    patientIds(result),
    ["test"]
  );
});

test("Owner tiene prioridad si posee ambos roles", async () => {

  const environment =
    createEnvironment({

      roles: ["owner", "developer"],

      documents: {

        real: createSearchPatient({

          isTest: false,
        }),
      },
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    patientIds(result),
    ["real"]
  );
});

test("Owner no activado no puede buscar", async () => {

  const environment =
    createEnvironment({

      center: {

        ownerActivated: false,
      },
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    DENIED
  );

  assertNoPatientQueries(environment);
});

test("Owner con UID diferente no puede buscar", async () => {

  const environment =
    createEnvironment({

      center: {

        ownerUid: "another-owner",
      },
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    DENIED
  );

  assertNoPatientQueries(environment);
});

test("Usuario de otro centro no puede buscar", async () => {

  const environment =
    createEnvironment({

      user: {

        centerId: "another-center",
      },
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    DENIED
  );

  assertNoPatientQueries(environment);
});

for (const role of [

  "patient",

  "worker",

  "unknown",

]) {

  test(`Rol no autorizado: ${role}`, async () => {

    const environment =
      createEnvironment({

        roles: [role],
      });

    await assert.rejects(

      () => environment.search({

        query: "maria",
      }),

      DENIED
    );

    assertNoPatientQueries(environment);
  });
}

test("Excluye pacientes eliminados", async () => {

  const environment =
    createOwner({

      deleted: createSearchPatient({

        deleted: true,
      }),

      visible: createSearchPatient({

        deleted: false,
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    patientIds(result),
    ["visible"]
  );
});

test("Incluye pacientes inactivos conservando su estado", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient({

        status: "inactive",
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.equal(
    result.clients.length,
    1
  );

  assert.equal(
    result.clients[0].status,
    "inactive"
  );
});

test("Developer no accede a indicadores test incorrectos", async () => {

  const environment =
    createDeveloper({

      incorrect: createSearchPatient({

        isTest: "true",
      }),

      correct: createSearchPatient({

        isTest: true,
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    patientIds(result),
    ["correct"]
  );
});

// ==================================================
// 3. PAGINACION - 8 PRUEBAS
// ==================================================

test("Pagina 75 pacientes en cuatro peticiones", async () => {

  const environment =
    createOwner(
      createSearchPatients(75)
    );

  const result =
    await collectPages(
      environment,
      "maria",
      20
    );

  assert.equal(result.ids.length, 75);

  assert.equal(result.pages, 4);

  assert.equal(result.cursor, null);

  assert.equal(
    new Set(result.ids).size,
    75
  );
});

test("Pagina 125 pacientes sin duplicados", async () => {

  const environment =
    createOwner(
      createSearchPatients(125)
    );

  const result =
    await collectPages(
      environment,
      "maria",
      50
    );

  assert.equal(result.ids.length, 125);

  assert.equal(
    new Set(result.ids).size,
    125
  );
});

test("Permite paginas de un paciente", async () => {

  const environment =
    createOwner(
      createSearchPatients(5)
    );

  const result =
    await collectPages(
      environment,
      "maria",
      1
    );

  assert.equal(result.ids.length, 5);

  assert.equal(
    new Set(result.ids).size,
    5
  );
});

test("Permite modificar el tamano de pagina", async () => {

  const environment =
    createOwner(
      createSearchPatients(75)
    );

  const first =
    await environment.search({

      query: "maria",

      pageSize: 10,
    });

  const second =
    await environment.search({

      query: "maria",

      pageSize: 30,

      cursor:
        first.pagination.nextCursor,
    });

  assert.equal(
    first.clients.length,
    10
  );

  assert.equal(
    second.clients.length,
    30
  );

  const ids = [

    ...patientIds(first),

    ...patientIds(second),
  ];

  assert.equal(
    new Set(ids).size,
    40
  );
});

test("Revalida usuario y centro en cada pagina", async () => {

  const environment =
    createOwner(
      createSearchPatients(75)
    );

  const result =
    await collectPages(
      environment,
      "maria",
      20
    );

  assert.equal(

    environment.reads.user,

    result.pages
  );

  assert.equal(

    environment.reads.center,

    result.pages
  );
});

test("Diferencia ausencia de resultados y limite de escaneo", async () => {

  const environment =
    createOwner({

      ...createSearchPatients(250, {

        surname: "Pérez",
      }),

      "patient-0251":
        createSearchPatient(),
    });

  const result =
    await environment.search({

      query: "maria gar",
    });

  assert.equal(
    result.clients.length,
    0
  );

  assert.equal(
    result.pagination.hasMore,
    true
  );

  assert.equal(
    result.pagination.scanLimitReached,
    true
  );

  assert.ok(
    result.pagination.nextCursor
  );
});

test("Encuentra pacientes despues del limite de escaneo", async () => {

  const environment =
    createOwner({

      ...createSearchPatients(250, {

        surname: "Pérez",
      }),

      "patient-0251":
        createSearchPatient(),
    });

  const result =
    await collectPages(
      environment,
      "maria gar"
    );

  assert.deepEqual(

    result.ids,

    ["patient-0251"]
  );

  assert.equal(
    result.pages,
    2
  );
});

test("Una coleccion vacia no genera cursor", async () => {

  const environment =
    createOwner();

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(
    result.clients,
    []
  );

  assert.equal(
    result.pagination.nextCursor,
    null
  );

  assert.equal(
    result.pagination.hasMore,
    false
  );
});

// ==================================================
// 4. SEGURIDAD ENTRE PETICIONES - 10 PRUEBAS
// ==================================================

async function createPaginatedEnvironment() {

  const environment =
    createOwner(
      createSearchPatients(75)
    );

  const first =
    await environment.search({

      query: "maria",

      pageSize: 10,
    });

  assert.ok(
    first.pagination.nextCursor
  );

  return {

    environment,

    cursor:
      first.pagination.nextCursor,
  };
}

test("Rechaza cursor de otra consulta", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  const before =
    environment.mock.queries.length;

  await assert.rejects(

    () => environment.search({

      query: "pedro",

      cursor,
    }),

    INVALID
  );

  assert.equal(

    environment.mock.queries.length,

    before
  );
});

test("Rechaza cursor de otro usuario", async () => {

  const {
    cursor,
  } = await createPaginatedEnvironment();

  const developer =
    createDeveloper();

  await assert.rejects(

    () => developer.search({

      query: "maria",

      cursor,
    }),

    INVALID
  );

  assertNoPatientQueries(developer);
});

test("Revocacion de permisos invalida la continuacion", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  const before =
    environment.mock.queries.length;

  environment.userData.roles = [];

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor,
    }),

    DENIED
  );

  assert.equal(

    environment.mock.queries.length,

    before
  );
});

test("Cambio de rol invalida el cursor anterior", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  environment.userData.roles = [
    "developer",
  ];

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor,
    }),

    INVALID
  );
});

test("Desactivacion del owner impide continuar", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  environment.centerData.ownerActivated =
    false;

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor,
    }),

    DENIED
  );
});

test("Cambio de centro impide continuar", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  environment.userData.centerId =
    "another-center";

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor,
    }),

    DENIED
  );
});

test("Rechaza un cursor manipulado", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  const raw =
    Buffer.from(cursor, "base64url");

  raw[raw.length - 1] ^= 1;

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor:
        raw.toString("base64url"),
    }),

    INVALID
  );
});

test("Rotacion de secreto invalida cursores anteriores", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  await assert.rejects(

    () => environment.search(

      {
        query: "maria",
        cursor,
      },

      OTHER_SECRET
    ),

    INVALID
  );
});

test("Rechaza cursor caducado antes de consultar pacientes", async () => {

  const environment =
    createOwner();

  const cursor =
    encodeClientSearchCursor(

      "patient-0001",

      {

        uid: OWNER_UID,

        centerId: CENTER_ID,

        role: "owner",

        plan:
          buildClientSearchPlan(
            "maria"
          ),
      },

      SECRET,

      Date.now() -
        CLIENT_SEARCH_CURSOR_TTL_MS -
        1000
    );

  await assert.rejects(

    () => environment.search({

      query: "maria",

      cursor,
    }),

    INVALID
  );

  assertNoPatientQueries(environment);
});

test("Permite continuar con una consulta normalizada equivalente", async () => {

  const {
    environment,
    cursor,
  } = await createPaginatedEnvironment();

  const result =
    await environment.search({

      query: "  MARÍA  ",

      cursor,
    });

  assert.equal(
    result.success,
    true
  );

  assert.ok(
    result.clients.length > 0
  );
});

// ==================================================
// 5. VALIDACION Y CONFIGURACION - 12 PRUEBAS
// ==================================================

for (const field of [

  "role",

  "centerId",

  "uid",

  "isTest",

  "afterDocumentId",

]) {

  test(`Rechaza campo manipulado: ${field}`, async () => {

    const environment =
      createOwner();

    await assert.rejects(

      () => environment.search({

        query: "maria",

        [field]: "manipulated",
      }),

      INVALID
    );

    assert.equal(
      environment.reads.user,
      0
    );

    assert.equal(
      environment.reads.center,
      0
    );

    assertNoPatientQueries(environment);
  });
}

test("Rechaza busqueda demasiado corta", async () => {

  const environment =
    createOwner();

  await assert.rejects(

    () => environment.search({

      query: "m",
    }),

    INVALID
  );

  assertNoPatientQueries(environment);
});

test("Rechaza tamano de pagina excesivo", async () => {

  const environment =
    createOwner();

  await assert.rejects(

    () => environment.search({

      query: "maria",

      pageSize: 51,
    }),

    INVALID
  );

  assertNoPatientQueries(environment);
});

test("Rechaza secreto insuficiente", async () => {

  const environment =
    createOwner();

  await assert.rejects(

    () => environment.search(

      {
        query: "maria",
      },

      "short"
    ),

    INTERNAL
  );

  assert.equal(
    environment.reads.user,
    0
  );

  assertNoPatientQueries(environment);
});

test("Rechaza referencia de usuario incorrecta", async () => {

  const environment =
    createEnvironment({

      userPath: "users/another-user",
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    INTERNAL
  );

  assertNoPatientQueries(environment);
});

test("Rechaza referencia de centro incorrecta", async () => {

  const environment =
    createEnvironment({

      centerPath: "centers/another-center",
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    INTERNAL
  );

  assertNoPatientQueries(environment);
});

test("Rechaza identidad vacia", async () => {

  const environment =
    createEnvironment({

      uid: "",
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    {
      code: "unauthenticated",
    }
  );

  assertNoPatientQueries(environment);
});

test("Rechaza centro interno vacio", async () => {

  const environment =
    createOwner();

  await assert.rejects(

    () => searchCenterClientsService(

      environment.centerRef,

      environment.userRef,

      OWNER_UID,

      "",

      {
        query: "maria",
      },

      SECRET
    ),

    INTERNAL
  );

  assertNoPatientQueries(environment);
});

// ==================================================
// 6. ERRORES Y CONTRATO PUBLICO - 8 PRUEBAS
// ==================================================

test("Usuario inexistente no puede buscar", async () => {

  const environment =
    createEnvironment({

      userExists: false,
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    DENIED
  );

  assertNoPatientQueries(environment);
});

test("Centro inexistente no puede consultarse", async () => {

  const environment =
    createEnvironment({

      centerExists: false,
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    {
      code: "not-found",
    }
  );

  assertNoPatientQueries(environment);
});

test("Propaga errores de lectura del usuario", async () => {

  const error =
    new Error("USER_READ_FAILED");

  const environment =
    createEnvironment({

      userError: error,
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    /USER_READ_FAILED/
  );

  assertNoPatientQueries(environment);
});

test("Propaga errores de lectura del centro", async () => {

  const error =
    new Error("CENTER_READ_FAILED");

  const environment =
    createEnvironment({

      centerError: error,
    });

  await assert.rejects(

    () => environment.search({

      query: "maria",
    }),

    /CENTER_READ_FAILED/
  );

  assertNoPatientQueries(environment);
});

test("Devuelve exactamente el contrato publico", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient(),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(

    Object.keys(result).sort(),

    [
      "clients",
      "pagination",
      "success",
    ]
  );
});

test("No expone estadisticas internas de paginacion", async () => {

  const environment =
    createOwner(
      createSearchPatients(75)
    );

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(

    Object.keys(result.pagination).sort(),

    [
      "hasMore",
      "nextCursor",
      "scanLimitReached",
    ]
  );
});

test("No expone informacion interna del paciente", async () => {

  const environment =
    createOwner({

      patient: createSearchPatient({

        clinicalNotes: "private-notes",

        medicalHistory: "private-history",

        userId: "private-user-id",

        createdBy: "private-owner-id",

        linking: {

          status: "pending",

          codeHash: "private-hash",
        },
      }),
    });

  const result =
    await environment.search({

      query: "maria",
    });

  assert.equal(
    result.clients.length,
    1
  );

  const json =
    JSON.stringify(result.clients);

  for (const value of [

    "private-notes",

    "private-history",

    "private-user-id",

    "private-owner-id",

    "private-hash",

  ]) {

    assert.equal(
      json.includes(value),
      false
    );
  }

  assert.equal(

    Object.hasOwn(
      result.clients[0],
      "search"
    ),

    false
  );
});

test("La respuesta puede serializarse como JSON", async () => {

  const environment =
    createOwner(
      createSearchPatients(25)
    );

  const result =
    await environment.search({

      query: "maria",
    });

  assert.deepEqual(

    JSON.parse(
      JSON.stringify(result)
    ),

    result
  );
});
