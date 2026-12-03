import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  isValidAppointmentStatus,
  type AppointmentStatus,
} from "./appointmentValidation";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  getAppointmentCurrentDateTime,
} from "./appointmentAvailability";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

import {
  consumePatientSessionPackage,
} from "../sessionPackages/sessionPackageConsumption";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentStatusInput {
  appointmentId: string;
  status: AppointmentStatus;
  consumeSessionPackage?: boolean;

  // Versión de la cita visualizada por el administrador.
  expectedVersion?: string;
}

export interface AppointmentStatusResult {
  success: true;
  appointmentId: string;
  status: AppointmentStatus;
}

// ==================================================
// TRANSICIONES PERMITIDAS
// ==================================================

const ALLOWED_TRANSITIONS: Record<
  AppointmentStatus,
  readonly AppointmentStatus[]
> = {
  pending: [
    "confirmed",
    "cancelled",
  ],

  confirmed: [
    "in_progress",
    "completed",
    "cancelled",
    "no_show",
  ],

  in_progress: [
    "completed",
  ],

  completed: [],

  cancelled: [],

  no_show: [],
};

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentStatusInput(
  value: unknown
): AppointmentStatusInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos del estado no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  if (
    Object.keys(input).some(
      (key) =>
        key !== "appointmentId" &&
        key !== "status" &&
        key !== "consumeSessionPackage" &&
        key !== "expectedVersion"
    ) ||
    (
      Object.prototype.hasOwnProperty.call(
        input,
        "consumeSessionPackage"
      ) &&
      typeof input.consumeSessionPackage !== "boolean"
    ) ||
    !Object.prototype.hasOwnProperty.call(
      input,
      "appointmentId"
    ) ||
    !Object.prototype.hasOwnProperty.call(
      input,
      "status"
    ) ||
    !isValidAppointmentStatus(input.status)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El estado de la cita no es válido."
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(
      input,
      "expectedVersion"
    ) &&
    (
      typeof input.expectedVersion !== "string" ||
      !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
        input.expectedVersion
      )
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La versión de la cita no es válida."
    );
  }

  if (
    input.consumeSessionPackage === true &&
    typeof input.expectedVersion !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Debes indicar la versión de la cita para consumir una sesión."
    );
  }

  if (
    input.consumeSessionPackage === true &&
    input.status !== "completed" &&
    input.status !== "cancelled" &&
    input.status !== "no_show"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Este estado no permite descontar sesiones del bono."
    );
  }

  return {
    appointmentId:
      validateAppointmentDocumentId(
        input.appointmentId
      ),

    status: input.status,

    ...(typeof input.expectedVersion === "string"
      ? {
          expectedVersion: input.expectedVersion,
        }
      : {}),

    ...(typeof input.consumeSessionPackage === "boolean"
      ? {
          consumeSessionPackage:
            input.consumeSessionPackage,
        }
      : {}),
  };
}

// ==================================================
// VALIDAR TRANSICIÓN
// ==================================================

export function assertAppointmentStatusTransition(
  currentStatus: AppointmentStatus,
  nextStatus: AppointmentStatus
): void {

  if (
    !isValidAppointmentStatus(currentStatus) ||
    !isValidAppointmentStatus(nextStatus)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El estado de la cita no es válido."
    );
  }

  if (currentStatus === nextStatus) {
    return;
  }

  if (
    !ALLOWED_TRANSITIONS[currentStatus]
      .includes(nextStatus)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se permite este cambio de estado."
    );
  }
}

// ==================================================
// CAMBIAR ESTADO DE CITA
// ==================================================

export async function setAppointmentStatus(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentStatusInput
): Promise<AppointmentStatusResult> {

  // ------------------------------------------------
  // BLOQUEO COMPARTIDO
  // ------------------------------------------------

  const lock =
    await readCenterAvailabilityLock(
      transaction,
      centerRef
    );

  const [
    userSnapshot,
    centerSnapshot,
  ] = await Promise.all([
    transaction.get(userRef),
    transaction.get(centerRef),
  ]);

  const role =
    resolveAppointmentManagementRole(
      uid,
      centerId,
      userSnapshot.data(),
      centerSnapshot.data()
    );

  // ------------------------------------------------
  // RECUPERAR CITA
  // ------------------------------------------------

  const appointmentRef = centerRef
    .collection("appointments")
    .doc(input.appointmentId);

  const appointmentSnapshot =
    await transaction.get(appointmentRef);

  if (!appointmentSnapshot.exists) {
    throw new HttpsError(
      "not-found",
      "La cita no existe o no está disponible."
    );
  }

  const storedAppointment =
    appointmentSnapshot.data();

  const clientId =
    validateAppointmentDocumentId(
      storedAppointment?.clientId
    );

  // ------------------------------------------------
  // COMPROBAR ACCESO AL PACIENTE
  // ------------------------------------------------

  const clientSnapshot =
    await transaction.get(
      centerRef
        .collection("clients")
        .doc(clientId)
    );

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    clientSnapshot.data()
  );

  const appointment =
    serializeFullCenterAppointment(
      appointmentSnapshot
    );

  if (appointment.deleted) {
    throw new HttpsError(
      "failed-precondition",
      "La cita ha sido eliminada."
    );
  }

  // ------------------------------------------------
  // VALIDAR CAMBIO DE ESTADO
  // ------------------------------------------------

  assertAppointmentStatusTransition(
    appointment.status,
    input.status
  );

  const shouldConsume =
    input.consumeSessionPackage === true;

  const hasExistingUsage =
    appointment.sessionPackageUsage !== null;

  // Evitar escrituras y consumos duplicados.

  if (appointment.status === input.status) {

    if (
      input.consumeSessionPackage !== undefined &&
      shouldConsume !== hasExistingUsage
    ) {
      throw new HttpsError(
        "failed-precondition",
        "La cita ya tiene este estado con una decisión de consumo diferente."
      );
    }

    return {
      success: true,
      appointmentId: input.appointmentId,
      status: appointment.status,
    };
  }

  // ------------------------------------------------
  // CONTROL DE CONCURRENCIA
  // ------------------------------------------------

  if (
    shouldConsume &&
    input.expectedVersion === undefined
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Falta la versión de la cita."
    );
  }

  if (
    input.expectedVersion !== undefined &&
    appointment.version !== input.expectedVersion
  ) {
    throw new HttpsError(
      "aborted",
      "La cita ha sido modificada desde que la abriste. Actualiza la agenda antes de continuar."
    );
  }

  // ------------------------------------------------
  // VALIDAR FECHA Y HORA
  // ------------------------------------------------

  const current =
    getAppointmentCurrentDateTime();

  const appointmentHasStarted =
    appointment.dateISO < current.dateISO ||
    (
      appointment.dateISO === current.dateISO &&
      appointment.startTime <= current.time
    );

  const appointmentHasEnded =
    appointment.dateISO < current.dateISO ||
    (
      appointment.dateISO === current.dateISO &&
      appointment.endTime <= current.time
    );

  if (
    (
      input.status === "in_progress" ||
      input.status === "completed"
    ) &&
    !appointmentHasStarted
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La cita todavía no ha comenzado."
    );
  }

  if (
    input.status === "no_show" &&
    !appointmentHasEnded
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La cita todavía no ha terminado."
    );
  }

  // ------------------------------------------------
  // CONSUMIR SESIÓN DEL BONO
  // ------------------------------------------------

  if (
    shouldConsume &&
    input.status !== "completed" &&
    input.status !== "cancelled" &&
    input.status !== "no_show"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Este estado no permite consumir sesiones."
    );
  }

  if (hasExistingUsage) {
    throw new HttpsError(
      "failed-precondition",
      "La cita ya tiene un consumo de bono asociado."
    );
  }

  const consumption = shouldConsume
    ? await consumePatientSessionPackage(
        transaction,
        centerRef,
        uid,
        {
          clientId,
          appointmentId: input.appointmentId,

          reason:
            input.status === "completed"
              ? "Sesión finalizada"
              : input.status === "cancelled"
                ? "Cita cancelada"
                : "Paciente no presentado",
        }
      )
    : null;

  // ------------------------------------------------
  // ACTUALIZAR ESTADO Y AUDITORÍA
  // ------------------------------------------------

  const timestamp =
    FieldValue.serverTimestamp();

  transaction.update(appointmentRef, {
    status: input.status,

    ...(consumption !== null
      ? {
          sessionPackageUsage: {
            packageId: consumption.packageId,
            movementId: consumption.movementId,
            consumedAt: consumption.consumedAt,
            consumedBy: consumption.consumedBy,
          },
        }
      : {}),

    cancelledAt:
      input.status === "cancelled"
        ? timestamp
        : null,

    cancelledBy:
      input.status === "cancelled"
        ? uid
        : null,

    updatedAt: timestamp,
    updatedBy: uid,
  });

  // ------------------------------------------------
  // ACTUALIZAR DISPONIBILIDAD
  // ------------------------------------------------

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return {
    success: true,
    appointmentId: input.appointmentId,
    status: input.status,
  };
}
