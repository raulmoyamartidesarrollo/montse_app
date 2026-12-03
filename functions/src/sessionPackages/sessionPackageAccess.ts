import { HttpsError } from "firebase-functions/v2/https";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "../appointments/appointmentAccess";

import {
  validateAppointmentDocumentId,
} from "../appointments/appointmentDetailsSerializer";

// ==================================================
// TIPOS
// ==================================================

export interface SessionPackageAccessContext {
  role: ReturnType<
    typeof resolveAppointmentManagementRole
  >;

  centerData: FirebaseFirestore.DocumentData;

  clientData: FirebaseFirestore.DocumentData;

  clientId: string;

  isTest: boolean;
}

// ==================================================
// COMPROBAR ACCESO A LOS BONOS DEL PACIENTE
// ==================================================

export async function readSessionPackageAccess(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  clientId: string
): Promise<SessionPackageAccessContext> {

  const validatedClientId =
    validateAppointmentDocumentId(clientId);

  const clientRef = centerRef
    .collection("clients")
    .doc(validatedClientId);

  const [
    userSnapshot,
    centerSnapshot,
    clientSnapshot,
  ] = await Promise.all([
    transaction.get(userRef),
    transaction.get(centerRef),
    transaction.get(clientRef),
  ]);

  const centerData =
    centerSnapshot.data();

  const clientData =
    clientSnapshot.data();

  const role =
    resolveAppointmentManagementRole(
      uid,
      centerId,
      userSnapshot.data(),
      centerData
    );

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    clientData
  );

  if (!centerData || !clientData) {
    throw new HttpsError(
      "failed-precondition",
      "No se ha encontrado el centro o el paciente."
    );
  }

  return {
    role,
    centerData,
    clientData,

    clientId: validatedClientId,

    isTest:
      clientData.isTest === true,
  };
}

// ==================================================
// COMPROBAR SI SE PUEDE ASIGNAR UN NUEVO BONO
// ==================================================

export function assertSessionPackagePurchaseAllowed(
  access: SessionPackageAccessContext
): void {

  if (
    access.clientData.deleted === true ||
    access.clientData.status !== "active"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se pueden asignar bonos a pacientes inactivos o eliminados."
    );
  }
}
