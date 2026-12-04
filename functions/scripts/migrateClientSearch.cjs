const {
  initializeApp,
  applicationDefault,
  deleteApp,
} = require("firebase-admin/app");

const {
  getFirestore,
  FieldPath,
} = require("firebase-admin/firestore");

const {
  evaluateClientSearchMigration,
} = require("../lib/clients/clientSearchMigration.js");

// ==================================================
// CONFIGURACION
// ==================================================

const PROJECT_ID = "montseapp-302eb";

const DATABASE_ID = "default";

const CENTER_ID = "montse-main";

const PAGE_SIZE = 100;

const APPLY_CONFIRMATION =
  `--confirm=${PROJECT_ID}/${CENTER_ID}`;

// ==================================================
// VALIDACION DE ARGUMENTOS
// ==================================================

function parseArguments(args) {

  if (
    args.length === 1 &&
    args[0] === "--dry-run"
  ) {
    return "dry-run";
  }

  if (
    args.length === 2 &&
    args.includes("--apply") &&
    args.includes(APPLY_CONFIRMATION)
  ) {
    return "apply";
  }

  throw new Error("INVALID_ARGUMENTS");
}

function validateEnvironment(env) {

  if (env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("EMULATOR_NOT_ALLOWED");
  }

  for (const key of [
    "GCLOUD_PROJECT",
    "GOOGLE_CLOUD_PROJECT",
  ]) {

    if (
      env[key] &&
      env[key] !== PROJECT_ID
    ) {
      throw new Error("PROJECT_MISMATCH");
    }
  }

  if (env.FIREBASE_CONFIG) {

    let config;

    try {
      config = JSON.parse(env.FIREBASE_CONFIG);
    } catch {
      throw new Error("INVALID_FIREBASE_CONFIG");
    }

    if (
      typeof config !== "object" ||
      config === null ||
      Array.isArray(config)
    ) {
      throw new Error("INVALID_FIREBASE_CONFIG");
    }

    if (
      Object.prototype.hasOwnProperty.call(
        config,
        "projectId"
      ) &&
      (
        typeof config.projectId !== "string" ||
        config.projectId.trim().length === 0
      )
    ) {
      throw new Error("INVALID_FIREBASE_CONFIG");
    }

    if (
      config.projectId &&
      config.projectId !== PROJECT_ID
    ) {
      throw new Error("PROJECT_MISMATCH");
    }
  }
}

// ==================================================
// ESTADISTICAS
// ==================================================

function createStatistics() {

  return {
    scanned: 0,

    missing: 0,

    outdated: 0,

    inconsistent: 0,

    upToDate: 0,

    invalid: 0,

    futureVersion: 0,

    disappeared: 0,

    wouldUpdate: 0,

    updated: 0,

    errors: 0,
  };
}

function registerDecision(
  statistics,
  decision,
  mode
) {

  if (decision.action === "update") {

    statistics[decision.reason]++;

    if (mode === "dry-run") {
      statistics.wouldUpdate++;
    } else {
      statistics.updated++;
    }

    return;
  }

  switch (decision.reason) {

    case "up-to-date":
      statistics.upToDate++;
      break;

    case "invalid-client":
      statistics.invalid++;
      break;

    case "future-version":
      statistics.futureVersion++;
      break;

    case "disappeared":
      statistics.disappeared++;
      break;

    default:
      throw new Error("UNKNOWN_DECISION");
  }
}

// ==================================================
// MIGRACION INDIVIDUAL
// ==================================================

/**
 * Vuelve a leer el paciente dentro de una transaccion.
 *
 * Si los datos cambian durante la operacion,
 * Firestore puede reintentar la transaccion.
 *
 * El indice siempre se calcula a partir de
 * los datos leidos en esa transaccion.
 */

async function migrateClient(
  db,
  clientRef
) {

  return db.runTransaction(
    async transaction => {

      const snapshot =
        await transaction.get(clientRef);

      if (!snapshot.exists) {

        return {
          action: "skip",
          reason: "disappeared",
        };
      }

      const decision =
        evaluateClientSearchMigration(
          snapshot.data()
        );

      if (decision.action === "update") {

        transaction.update(clientRef, {

          search: decision.search,

        });
      }

      return decision;
    }
  );
}

// ==================================================
// MIGRACION PAGINADA
// ==================================================

async function runMigration(
  db,
  mode,
  statistics
) {

  if (
    mode !== "dry-run" &&
    mode !== "apply"
  ) {
    throw new Error("INVALID_MODE");
  }

  const centerRef = db
    .collection("centers")
    .doc(CENTER_ID);

  const centerSnapshot =
    await centerRef.get();

  if (!centerSnapshot.exists) {
    throw new Error("CENTER_NOT_FOUND");
  }

  const clientsRef =
    centerRef.collection("clients");

  let cursor = null;

  let pageNumber = 0;

  while (true) {

    let query = clientsRef
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);

    if (cursor) {
      query = query.startAfter(cursor);
    }

    const snapshot =
      await query.get();

    if (snapshot.empty) {
      break;
    }

    pageNumber++;

    for (const document of snapshot.docs) {

      statistics.scanned++;

      try {

        const decision =
          mode === "dry-run"

            ? evaluateClientSearchMigration(
                document.data()
              )

            : await migrateClient(
                db,
                document.ref
              );

        registerDecision(
          statistics,
          decision,
          mode
        );

      } catch {

        statistics.errors++;

        // No mostrar identificadores, datos
        // personales ni errores originales.

        console.error(
          "ERROR: No se pudo procesar un documento."
        );
      }
    }

    cursor =
      snapshot.docs[snapshot.docs.length - 1];

    console.log(
      `Pagina ${pageNumber}: ` +
      `${statistics.scanned} documentos examinados.`
    );

    if (snapshot.size < PAGE_SIZE) {
      break;
    }
  }
}

// ==================================================
// EJECUCION PRINCIPAL
// ==================================================

async function main() {

  let app = null;

  const statistics = createStatistics();

  try {

    const mode =
      parseArguments(process.argv.slice(2));

    validateEnvironment(process.env);

    console.log("");
    console.log("MIGRACION DE BUSQUEDA DE PACIENTES");
    console.log("---------------------------------");
    console.log("Proyecto:", PROJECT_ID);
    console.log("Base de datos:", DATABASE_ID);
    console.log("Centro:", CENTER_ID);
    console.log("Modo:", mode);
    console.log("Tamano de pagina:", PAGE_SIZE);
    console.log("");

    app = initializeApp({

      credential: applicationDefault(),

      projectId: PROJECT_ID,

    });

    const db = getFirestore(
      app,
      DATABASE_ID
    );

    await runMigration(
      db,
      mode,
      statistics
    );

    console.log("");
    console.log("========== RESULTADO ==========");

    console.log(
      JSON.stringify(
        statistics,
        null,
        2
      )
    );

    if (statistics.errors > 0) {

      console.error(
        "Migracion finalizada con errores."
      );

      process.exitCode = 1;

    } else if (
      statistics.invalid > 0 ||
      statistics.futureVersion > 0 ||
      statistics.disappeared > 0
    ) {

      console.warn(
        "Proceso finalizado con documentos pendientes de revision."
      );

      process.exitCode = 2;

    } else {

      console.log(
        "Proceso finalizado correctamente."
      );
    }

  } catch (error) {

    const safeErrors = new Set([
      "INVALID_ARGUMENTS",
      "EMULATOR_NOT_ALLOWED",
      "PROJECT_MISMATCH",
      "INVALID_FIREBASE_CONFIG",
      "CENTER_NOT_FOUND",
      "INVALID_MODE",
    ]);

    const message =
      safeErrors.has(error?.message)

        ? error.message

        : "MIGRATION_FAILED";

    console.error("ERROR:", message);

    console.error(
      JSON.stringify(statistics, null, 2)
    );

    console.log("");
    console.log("Uso permitido:");
    console.log("");
    console.log(
      "node functions/scripts/migrateClientSearch.cjs --dry-run"
    );
    console.log("");
    console.log(
      "node functions/scripts/migrateClientSearch.cjs " +
      "--apply " + APPLY_CONFIRMATION
    );

    process.exitCode = 1;

  } finally {

    if (app) {
      await deleteApp(app);
    }
  }
}

// ==================================================
// EXPORTACIONES PARA PRUEBAS
// ==================================================

module.exports = {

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
};

// Importar el modulo desde las pruebas
// no debe ejecutar la migracion.

if (require.main === module) {

  main().catch(() => {

    console.error("ERROR: MIGRATION_FAILED");

    process.exitCode = 1;
  });
}
