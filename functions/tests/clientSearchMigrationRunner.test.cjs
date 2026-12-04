const test = require("node:test");
const assert = require("node:assert/strict");

const {
  PROJECT_ID,
  DATABASE_ID,
  CENTER_ID,
  PAGE_SIZE,
  APPLY_CONFIRMATION,
  parseArguments,
  validateEnvironment,
  createStatistics,
  registerDecision,
  migrateClient,
  runMigration,
} = require("../scripts/migrateClientSearch.cjs");

const {
  buildClientSearchIndexData,
} = require("../lib/clients/clientSearchData.js");

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const BASE_CLIENT = Object.freeze({
  name: "María",
  surname: "García López",
  phone: "666123456",
  email: "paciente@example.com",
  status: "active",
  deleted: false,
  isTest: false,
});

function correctSearch() {
  return buildClientSearchIndexData(BASE_CLIENT);
}

// ==================================================
// FIRESTORE SIMULADO
// ==================================================

function createMockFirestore(
  initialDocuments = {},
  options = {}
) {

  const documents = new Map(
    Object.entries(
      structuredClone(initialDocuments)
    )
  );

  const writes = [];

  const reads = [];

  const pages = [];

  let transactionCount = 0;

  function createSnapshot(id, data) {

    return {
      id,

      ref: {
        id,
      },

      exists: data !== undefined,

      data() {
        return structuredClone(data);
      },
    };
  }

  function createQuery(
    cursor = null,
    pageSize = PAGE_SIZE
  ) {

    return {

      orderBy() {
        return this;
      },

      limit(value) {
        return createQuery(cursor, value);
      },

      startAfter(snapshot) {
        return createQuery(
          snapshot.id,
          pageSize
        );
      },

      async get() {

        const ids = [...documents.keys()]
          .sort()
          .filter(
            id => cursor === null || id > cursor
          )
          .slice(0, pageSize);

        pages.push([...ids]);

        const docs = ids.map(
          id => createSnapshot(
            id,
            documents.get(id)
          )
        );

        return {
          docs,
          empty: docs.length === 0,
          size: docs.length,
        };
      },
    };
  }

  const db = {

    collection(name) {

      assert.equal(name, "centers");

      return {

        doc(centerId) {

          assert.equal(centerId, CENTER_ID);

          return {

            async get() {

              return {
                exists:
                  options.centerExists !== false,
              };
            },

            collection(collectionName) {

              assert.equal(
                collectionName,
                "clients"
              );

              return createQuery();
            },
          };
        },
      };
    },

    async runTransaction(operation) {

      transactionCount++;

      const pendingWrites = [];

      const transaction = {

        async get(ref) {

          reads.push(ref.id);

          if (options.beforeRead) {

            options.beforeRead(
              documents,
              ref.id
            );
          }

          return createSnapshot(
            ref.id,
            documents.get(ref.id)
          );
        },

        update(ref, data) {

          if (
            options.failWriteIds?.includes(
              ref.id
            )
          ) {
            throw new Error(
              "Simulated write error"
            );
          }

          assert.ok(
            documents.has(ref.id)
          );

          pendingWrites.push({
            id: ref.id,
            data: structuredClone(data),
          });
        },
      };

      const result =
        await operation(transaction);

      if (options.failCommit) {
        throw new Error(
          "Simulated commit error"
        );
      }

      for (const write of pendingWrites) {

        documents.set(write.id, {

          ...documents.get(write.id),

          ...write.data,
        });

        writes.push(write);
      }

      return result;
    },
  };

  return {
    db,
    documents,
    writes,
    reads,
    pages,

    get transactionCount() {
      return transactionCount;
    },
  };
}

// ==================================================
// 1. CONFIGURACION - 4 PRUEBAS
// ==================================================

test("Utiliza exclusivamente el proyecto previsto", () => {
  assert.equal(PROJECT_ID, "montseapp-302eb");
});

test("Utiliza la base de datos prevista", () => {
  assert.equal(DATABASE_ID, "default");
});

test("Utiliza exclusivamente el centro previsto", () => {
  assert.equal(CENTER_ID, "montse-main");
});

test("Utiliza paginas de 100 documentos", () => {
  assert.equal(PAGE_SIZE, 100);
});

// ==================================================
// 2. ARGUMENTOS - 10 PRUEBAS
// ==================================================

test("Admite simulacion sin escrituras", () => {
  assert.equal(
    parseArguments(["--dry-run"]),
    "dry-run"
  );
});

test("Admite escritura con confirmacion exacta", () => {
  assert.equal(
    parseArguments([
      "--apply",
      APPLY_CONFIRMATION,
    ]),
    "apply"
  );
});

test("Admite confirmacion antes del modo apply", () => {
  assert.equal(
    parseArguments([
      APPLY_CONFIRMATION,
      "--apply",
    ]),
    "apply"
  );
});

const invalidArguments = [
  [],
  ["--apply"],
  ["--unknown"],
  ["--apply", "--confirm=wrong-project"],
  ["--dry-run", "--apply"],
  ["--dry-run", "--extra"],
  ["--apply", APPLY_CONFIRMATION, "--extra"],
];

for (const args of invalidArguments) {

  test(
    `Rechaza argumentos: ${JSON.stringify(args)}`,
    () => {

      assert.throws(
        () => parseArguments(args),
        /INVALID_ARGUMENTS/
      );
    }
  );
}

// ==================================================
// 3. ENTORNO - 10 PRUEBAS
// ==================================================

test("Admite un entorno sin variables de proyecto", () => {
  assert.doesNotThrow(
    () => validateEnvironment({})
  );
});

test("Admite GCLOUD_PROJECT correcto", () => {
  assert.doesNotThrow(
    () => validateEnvironment({
      GCLOUD_PROJECT: PROJECT_ID,
    })
  );
});

test("Admite GOOGLE_CLOUD_PROJECT correcto", () => {
  assert.doesNotThrow(
    () => validateEnvironment({
      GOOGLE_CLOUD_PROJECT: PROJECT_ID,
    })
  );
});

test("Admite FIREBASE_CONFIG correcto", () => {
  assert.doesNotThrow(
    () => validateEnvironment({
      FIREBASE_CONFIG: JSON.stringify({
        projectId: PROJECT_ID,
      }),
    })
  );
});

test("Rechaza GCLOUD_PROJECT incorrecto", () => {
  assert.throws(
    () => validateEnvironment({
      GCLOUD_PROJECT: "wrong-project",
    }),
    /PROJECT_MISMATCH/
  );
});

test("Rechaza GOOGLE_CLOUD_PROJECT incorrecto", () => {
  assert.throws(
    () => validateEnvironment({
      GOOGLE_CLOUD_PROJECT: "wrong-project",
    }),
    /PROJECT_MISMATCH/
  );
});

test("Rechaza configuracion de otro proyecto", () => {
  assert.throws(
    () => validateEnvironment({
      FIREBASE_CONFIG: JSON.stringify({
        projectId: "wrong-project",
      }),
    }),
    /PROJECT_MISMATCH/
  );
});

test("Rechaza FIREBASE_CONFIG invalido", () => {
  assert.throws(
    () => validateEnvironment({
      FIREBASE_CONFIG: "invalid-json",
    }),
    /INVALID_FIREBASE_CONFIG/
  );
});

test("Rechaza Firestore Emulator", () => {
  assert.throws(
    () => validateEnvironment({
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    }),
    /EMULATOR_NOT_ALLOWED/
  );
});

test("Rechaza variables de proyecto contradictorias", () => {
  assert.throws(
    () => validateEnvironment({
      GCLOUD_PROJECT: PROJECT_ID,
      GOOGLE_CLOUD_PROJECT: "wrong-project",
    }),
    /PROJECT_MISMATCH/
  );
});

// ==================================================
// 4. ESTADISTICAS - 8 PRUEBAS
// ==================================================

test("Inicializa todos los contadores a cero", () => {

  const statistics = createStatistics();

  assert.equal(
    Object.keys(statistics).length,
    11
  );

  for (const value of Object.values(statistics)) {
    assert.equal(value, 0);
  }
});

test("Contabiliza cambios previstos sin escrituras", () => {

  const statistics = createStatistics();

  registerDecision(
    statistics,
    {
      action: "update",
      reason: "missing",
    },
    "dry-run"
  );

  assert.equal(statistics.missing, 1);
  assert.equal(statistics.wouldUpdate, 1);
  assert.equal(statistics.updated, 0);
});

test("Contabiliza cambios aplicados", () => {

  const statistics = createStatistics();

  registerDecision(
    statistics,
    {
      action: "update",
      reason: "inconsistent",
    },
    "apply"
  );

  assert.equal(statistics.inconsistent, 1);
  assert.equal(statistics.updated, 1);
  assert.equal(statistics.wouldUpdate, 0);
});

for (const [reason, counter] of [
  ["up-to-date", "upToDate"],
  ["invalid-client", "invalid"],
  ["future-version", "futureVersion"],
  ["disappeared", "disappeared"],
]) {

  test(`Contabiliza documentos omitidos: ${reason}`, () => {

    const statistics = createStatistics();

    registerDecision(
      statistics,
      {
        action: "skip",
        reason,
      },
      "apply"
    );

    assert.equal(statistics[counter], 1);
    assert.equal(statistics.updated, 0);
  });
}

test("Rechaza decisiones de omision desconocidas", () => {

  assert.throws(
    () => registerDecision(
      createStatistics(),
      {
        action: "skip",
        reason: "unknown",
      },
      "apply"
    ),
    /UNKNOWN_DECISION/
  );
});

// ==================================================
// 5. TRANSACCIONES - 10 PRUEBAS
// ==================================================

test("Migra un paciente sin indice", async () => {

  const mock = createMockFirestore({
    patient: BASE_CLIENT,
  });

  const result = await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.equal(result.action, "update");

  assert.deepEqual(
    mock.documents.get("patient").search,
    correctSearch()
  );

  assert.equal(mock.writes.length, 1);
});

test("Actualiza exclusivamente el campo search", async () => {

  const mock = createMockFirestore({
    patient: BASE_CLIENT,
  });

  await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.deepEqual(
    Object.keys(mock.writes[0].data),
    ["search"]
  );
});

test("Conserva datos personales y estados", async () => {

  const mock = createMockFirestore({
    patient: BASE_CLIENT,
  });

  await migrateClient(
    mock.db,
    { id: "patient" }
  );

  const { search, ...original } =
    mock.documents.get("patient");

  assert.deepEqual(original, BASE_CLIENT);
  assert.deepEqual(search, correctSearch());
});

test("No escribe si el indice ya esta actualizado", async () => {

  const mock = createMockFirestore({
    patient: {
      ...BASE_CLIENT,
      search: correctSearch(),
    },
  });

  const result = await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.equal(result.reason, "up-to-date");
  assert.equal(mock.writes.length, 0);
});

test("No escribe documentos invalidos", async () => {

  const mock = createMockFirestore({
    patient: { name: "" },
  });

  const result = await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.equal(result.reason, "invalid-client");
  assert.equal(mock.writes.length, 0);
});

test("No sobrescribe versiones futuras", async () => {

  const mock = createMockFirestore({
    patient: {
      ...BASE_CLIENT,
      search: { version: 999 },
    },
  });

  const result = await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.equal(result.reason, "future-version");
  assert.equal(mock.writes.length, 0);
});

test("Detecta documentos desaparecidos", async () => {

  const mock = createMockFirestore();

  const result = await migrateClient(
    mock.db,
    { id: "patient" }
  );

  assert.equal(result.reason, "disappeared");
  assert.equal(mock.writes.length, 0);
});

test("Calcula el indice usando los datos mas recientes", async () => {

  const mock = createMockFirestore(
    {
      patient: BASE_CLIENT,
    },
    {
      beforeRead(documents, id) {

        documents.set(id, {
          ...documents.get(id),
          phone: "777123456",
        });
      },
    }
  );

  await migrateClient(
    mock.db,
    { id: "patient" }
  );

  const patient =
    mock.documents.get("patient");

  assert.equal(patient.phone, "777123456");
  assert.equal(patient.search.phone, "777123456");

  assert.equal(
    patient.search.phonePrefixes.includes(
      "666123456"
    ),
    false
  );
});

test("No repite escrituras en una segunda migracion", async () => {

  const mock = createMockFirestore({
    patient: BASE_CLIENT,
  });

  await migrateClient(mock.db, { id: "patient" });

  await migrateClient(mock.db, { id: "patient" });

  assert.equal(mock.writes.length, 1);
  assert.equal(mock.transactionCount, 2);
});

test("No confirma cambios cuando falla la transaccion", async () => {

  const mock = createMockFirestore(
    {
      patient: BASE_CLIENT,
    },
    {
      failCommit: true,
    }
  );

  await assert.rejects(
    () => migrateClient(
      mock.db,
      { id: "patient" }
    )
  );

  assert.equal(mock.writes.length, 0);

  assert.deepEqual(
    mock.documents.get("patient"),
    BASE_CLIENT
  );
});

// ==================================================
// 6. EJECUCION PAGINADA - 10 PRUEBAS
// ==================================================

test("Rechaza modos de ejecucion desconocidos", async () => {

  const mock = createMockFirestore();

  await assert.rejects(
    () => runMigration(
      mock.db,
      "invalid",
      createStatistics()
    ),
    /INVALID_MODE/
  );
});

test("Rechaza centros inexistentes", async () => {

  const mock = createMockFirestore(
    {},
    { centerExists: false }
  );

  await assert.rejects(
    () => runMigration(
      mock.db,
      "dry-run",
      createStatistics()
    ),
    /CENTER_NOT_FOUND/
  );
});

test("Admite una coleccion vacia", async () => {

  const mock = createMockFirestore();

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "dry-run",
    statistics
  );

  assert.equal(statistics.scanned, 0);
  assert.equal(mock.writes.length, 0);
});

test("Dry-run no realiza ninguna escritura ni transaccion", async () => {

  const mock = createMockFirestore({
    patient: BASE_CLIENT,
  });

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "dry-run",
    statistics
  );

  assert.equal(statistics.scanned, 1);
  assert.equal(statistics.wouldUpdate, 1);
  assert.equal(statistics.updated, 0);
  assert.equal(mock.writes.length, 0);
  assert.equal(mock.transactionCount, 0);
});

test("Apply migra todos los pacientes pendientes", async () => {

  const mock = createMockFirestore({
    patient1: BASE_CLIENT,
    patient2: BASE_CLIENT,
    patient3: BASE_CLIENT,
  });

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "apply",
    statistics
  );

  assert.equal(statistics.scanned, 3);
  assert.equal(statistics.updated, 3);
  assert.equal(mock.writes.length, 3);
});

test("Pagina correctamente 250 pacientes", async () => {

  const documents = {};

  for (let i = 0; i < 250; i++) {

    documents[
      `patient-${String(i).padStart(4, "0")}`
    ] = BASE_CLIENT;
  }

  const mock = createMockFirestore(documents);

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "dry-run",
    statistics
  );

  assert.equal(statistics.scanned, 250);
  assert.equal(statistics.wouldUpdate, 250);

  assert.deepEqual(
    mock.pages.map(page => page.length),
    [100, 100, 50]
  );

  assert.equal(
    new Set(mock.pages.flat()).size,
    250
  );

  assert.equal(mock.writes.length, 0);
});

test("Pagina correctamente un multiplo exacto de 100", async () => {

  const documents = {};

  for (let i = 0; i < 200; i++) {

    documents[
      `patient-${String(i).padStart(4, "0")}`
    ] = BASE_CLIENT;
  }

  const mock = createMockFirestore(documents);

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "dry-run",
    statistics
  );

  assert.equal(statistics.scanned, 200);

  assert.deepEqual(
    mock.pages.map(page => page.length),
    [100, 100, 0]
  );
});

test("Contabiliza correctamente documentos mixtos", async () => {

  const mock = createMockFirestore({

    missing: BASE_CLIENT,

    current: {
      ...BASE_CLIENT,
      search: correctSearch(),
    },

    invalid: {
      name: "",
    },

    future: {
      ...BASE_CLIENT,
      search: { version: 999 },
    },

    inconsistent: {
      ...BASE_CLIENT,
      search: {},
    },
  });

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "apply",
    statistics
  );

  assert.equal(statistics.scanned, 5);
  assert.equal(statistics.updated, 2);
  assert.equal(statistics.missing, 1);
  assert.equal(statistics.inconsistent, 1);
  assert.equal(statistics.upToDate, 1);
  assert.equal(statistics.invalid, 1);
  assert.equal(statistics.futureVersion, 1);
  assert.equal(statistics.errors, 0);
});

test("Continua la migracion tras un error individual", async () => {

  const mock = createMockFirestore(
    {
      patient1: BASE_CLIENT,
      patient2: BASE_CLIENT,
      patient3: BASE_CLIENT,
    },
    {
      failWriteIds: ["patient2"],
    }
  );

  const statistics = createStatistics();

  await runMigration(
    mock.db,
    "apply",
    statistics
  );

  assert.equal(statistics.scanned, 3);
  assert.equal(statistics.updated, 2);
  assert.equal(statistics.errors, 1);

  assert.equal(
    mock.documents.get("patient2").search,
    undefined
  );

  assert.ok(
    mock.documents.get("patient3").search
  );
});

test("Una segunda ejecucion completa no realiza escrituras", async () => {

  const mock = createMockFirestore({
    patient1: BASE_CLIENT,
    patient2: BASE_CLIENT,
  });

  const first = createStatistics();

  await runMigration(
    mock.db,
    "apply",
    first
  );

  const second = createStatistics();

  await runMigration(
    mock.db,
    "apply",
    second
  );

  assert.equal(first.updated, 2);
  assert.equal(second.updated, 0);
  assert.equal(second.upToDate, 2);
  assert.equal(mock.writes.length, 2);
});
