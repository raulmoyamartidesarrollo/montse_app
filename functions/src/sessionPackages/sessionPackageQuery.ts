import {
  readSessionPackageAccess,
} from "./sessionPackageAccess";

import {
  validateGetSessionPackagesInput,
} from "./sessionPackageValidation";

import {
  readPatientSessionPackages,
  calculateSessionPackageSummary,
  selectNextSessionPackage,
  type SessionPackageSummary,
} from "./sessionPackageRepository";

import type {
  SerializedSessionPackage,
} from "./sessionPackageSerializer";

import type {
  GetSessionPackagesInput,
} from "./sessionPackageTypes";

// ==================================================
// RESPUESTA DE CONSULTA
// ==================================================

export interface GetPatientSessionPackagesResult {
  success: true;

  clientId: string;

  summary: SessionPackageSummary;

  nextPackageId: string | null;

  packages: SerializedSessionPackage[];
}

// ==================================================
// CONSULTAR BONOS DEL PACIENTE
// ==================================================

export async function getPatientSessionPackages(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  rawInput: GetSessionPackagesInput
): Promise<GetPatientSessionPackagesResult> {

  const input =
    validateGetSessionPackagesInput(
      rawInput
    );

  // ------------------------------------------------
  // COMPROBAR PERMISOS
  // ------------------------------------------------

  await readSessionPackageAccess(
    transaction,
    centerRef,
    userRef,
    uid,
    centerId,
    input.clientId
  );

  // ------------------------------------------------
  // RECUPERAR BONOS
  // ------------------------------------------------

  const records =
    await readPatientSessionPackages(
      transaction,
      centerRef,
      input.clientId
    );

  // ------------------------------------------------
  // CALCULAR SALDO TOTAL
  // ------------------------------------------------

  const summary =
    calculateSessionPackageSummary(
      records
    );

  // ------------------------------------------------
  // IDENTIFICAR SIGUIENTE BONO FIFO
  // ------------------------------------------------

  const nextPackage =
    selectNextSessionPackage(
      records
    );

  // ------------------------------------------------
  // RESPUESTA
  // ------------------------------------------------

  return {
    success: true,

    clientId: input.clientId,

    summary,

    nextPackageId:
      nextPackage?.data.id ?? null,

    packages:
      records.map(
        (record) => record.data
      ),
  };
}
