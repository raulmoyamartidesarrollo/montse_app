import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  APPOINTMENT_DURATION_MINUTES,
  validateAppointmentNotes,
  calculateAppointmentEndTime,
} from "./appointmentValidation";

import {
  validateAppointmentBookingDate,
} from "./appointmentRecurrence";

import {
  calculateDayAvailability,
  assertAppointmentSlotAvailable,
  getAppointmentCurrentDateTime,
} from "./appointmentAvailability";

import {
  readCenterAvailabilityData,
} from "./appointmentRepository";

import {
  validateAppointmentDocumentId,
  serializeFullCenterAppointment,
} from "./appointmentDetailsSerializer";

import {
  validateAppointmentPreviewInput,
  type AppointmentPreviewInput,
} from "./appointmentPreview";

import {
  resolveAppointmentManagementRole,
  assertFullAppointmentAccess,
} from "./appointmentAccess";

import {
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} from "../schedules/availabilityLock";

// ==================================================
// TIPOS
// ==================================================

export interface AppointmentUpdateInput
  extends AppointmentPreviewInput {

  appointmentId: string;
  notes: string;

  // Versión de la cita al abrir el formulario.
  expectedVersion: string;
}

export interface AppointmentUpdateResult {
  success: true;
  appointmentId: string;
  dateISO: string;
  startTime: string;
  endTime: string;
}

// ==================================================
// VALIDAR PETICIÓN
// ==================================================

export function validateAppointmentUpdateInput(
  value: unknown
): AppointmentUpdateInput {

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Los datos de modificación no son válidos."
    );
  }

  const input =
    value as Record<string, unknown>;

  const {
    appointmentId,
    notes,
    expectedVersion,
    ...previewInput
  } = input;

  const preview =
    validateAppointmentPreviewInput(
      previewInput
    );

  if (
    Object.prototype.hasOwnProperty.call(
      previewInput,
      "recurrence"
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La modificación individual no admite recurrencia."
    );
  }

  if (
    typeof expectedVersion !== "string" ||
    !/^-?(0|[1-9][0-9]{0,11}):[0-9]{9}$/.test(
      expectedVersion
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "La versión de la cita no es válida."
    );
  }

  return {
    ...preview,

    expectedVersion,

    appointmentId:
      validateAppointmentDocumentId(
        appointmentId
      ),

    notes:
      validateAppointmentNotes(notes),
  };
}

// ==================================================
// MODIFICAR CITA
// ==================================================

export async function updateAppointment(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentUpdateInput
): Promise<AppointmentUpdateResult> {

  // ------------------------------------------------
  // BLOQUEO DE DISPONIBILIDAD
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
  // RECUPERAR CITA EXISTENTE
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

  const originalClientId =
    validateAppointmentDocumentId(
      storedAppointment?.clientId
    );

  // ------------------------------------------------
  // COMPROBAR ACCESO AL PACIENTE ORIGINAL
  // ------------------------------------------------

  const originalClientSnapshot =
    await transaction.get(
      centerRef
        .collection("clients")
        .doc(originalClientId)
    );

  assertFullAppointmentAccess(
    role,
    originalClientSnapshot.exists,
    originalClientSnapshot.data()
  );

  const appointment =
    serializeFullCenterAppointment(
      appointmentSnapshot
    );

  // ------------------------------------------------
  // VALIDAR ESTADO DE LA CITA
  // ------------------------------------------------

  if (
    appointment.deleted ||
    (
      appointment.status !== "pending" &&
      appointment.status !== "confirmed"
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Esta cita no se puede modificar."
    );
  }

  // ------------------------------------------------
  // CONTROL DE CONCURRENCIA
  // ------------------------------------------------

  if (
    appointment.version !== input.expectedVersion
  ) {
    throw new HttpsError(
      "aborted",
      "La cita ha sido modificada desde que la abriste. Actualiza la agenda antes de volver a editarla."
    );
  }

  // ------------------------------------------------
  // PROTEGER VINCULACIONES CLÍNICAS
  // ------------------------------------------------

  if (
    appointment.clientId !== input.clientId &&
    (
      appointment.clinicalEpisodeId !== null ||
      appointment.clinicalSessionId !== null
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede cambiar el paciente de una cita vinculada a su historial clínico."
    );
  }

  // ------------------------------------------------
  // PROTEGER VINCULACIONES RECURRENTES
  // ------------------------------------------------

  if (
    appointment.clientId !== input.clientId &&
    appointment.recurrenceId !== null
  ) {
    throw new HttpsError(
      "failed-precondition",
      "No se puede cambiar el paciente de una cita perteneciente a una serie recurrente."
    );
  }

  // ------------------------------------------------
  // PACIENTE Y SERVICIO SELECCIONADOS
  // ------------------------------------------------

  const serviceChanged =
    appointment.serviceId !== input.serviceId;

  // Reutilizar el paciente original cuando no cambia.
  // Consultar el servicio solamente si ha cambiado.

  const [
    clientSnapshot,
    serviceSnapshot,
  ] = await Promise.all([
    originalClientId === input.clientId
      ? Promise.resolve(originalClientSnapshot)
      : transaction.get(
          centerRef
            .collection("clients")
            .doc(input.clientId)
        ),

    serviceChanged
      ? transaction.get(
          centerRef
            .collection("services")
            .doc(input.serviceId)
        )
      : Promise.resolve(null),
  ]);

  const client =
    clientSnapshot.data();

  assertFullAppointmentAccess(
    role,
    clientSnapshot.exists,
    client
  );

  if (client?.status === "inactive") {
    throw new HttpsError(
      "failed-precondition",
      "El paciente está inactivo."
    );
  }

  const patientName = [
    typeof client?.name === "string"
      ? client.name.trim()
      : "",

    typeof client?.surname === "string"
      ? client.surname.trim()
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (
    patientName.length === 0 ||
    patientName.length > 300
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El nombre del paciente no es válido."
    );
  }

  const service =
    serviceSnapshot?.data();

  let serviceName =
    appointment.serviceName;

  let priceCents =
    appointment.priceCents;

  // Si cambiamos de servicio, obtenemos
  // su configuración y precio actuales.

  if (serviceChanged) {
    if (
      !serviceSnapshot?.exists ||
      !service ||
      service.deleted === true ||
      service.active !== true ||
      typeof service.name !== "string" ||
      service.name.trim().length === 0 ||
      service.name.trim().length > 300 ||
      typeof service.priceCents !== "number" ||
      !Number.isSafeInteger(service.priceCents) ||
      service.priceCents < 0 ||
      service.priceCents > 1000000 ||
      service.durationMinutes !==
        APPOINTMENT_DURATION_MINUTES
    ) {
      throw new HttpsError(
        "failed-precondition",
        "El servicio seleccionado no está disponible."
      );
    }

    serviceName = service.name.trim();
    priceCents = service.priceCents;
  }

  // ------------------------------------------------
  // VALIDAR FECHA Y HORA
  // ------------------------------------------------

  const now = new Date();

  const current =
    getAppointmentCurrentDateTime(now);

  validateAppointmentBookingDate(
    input.dateISO,
    current.dateISO
  );

  const endTime =
    calculateAppointmentEndTime(
      input.startTime
    );

  const scheduleChanged =
    appointment.dateISO !== input.dateISO ||
    appointment.startTime !== input.startTime;

  // ------------------------------------------------
  // COMPROBAR NUEVA DISPONIBILIDAD
  // ------------------------------------------------

  if (scheduleChanged) {
    const data =
      await readCenterAvailabilityData(
        transaction,
        centerRef,
        centerSnapshot,
        {
          fromDateISO: input.dateISO,
          toDateISO: input.dateISO,
        }
      );

    const availability =
      calculateDayAvailability(
        {
          dateISO: input.dateISO,
          ...data,

          excludedAppointmentId:
            input.appointmentId,
        },
        now
      );

    assertAppointmentSlotAvailable(
      availability,
      input.startTime
    );
  }

  // ------------------------------------------------
  // DETECTAR CAMBIOS
  // ------------------------------------------------

  const hasChanges =
    scheduleChanged ||
    serviceChanged ||
    appointment.clientId !== input.clientId ||
    appointment.patientName !== patientName ||
    appointment.notes !== input.notes;

  if (!hasChanges) {
    return {
      success: true,
      appointmentId: input.appointmentId,
      dateISO: appointment.dateISO,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
    };
  }

  // ------------------------------------------------
  // ACTUALIZAR CITA
  // ------------------------------------------------

  transaction.update(appointmentRef, {
    clientId: input.clientId,
    patientName,

    serviceId: input.serviceId,
    serviceName,
    priceCents,

    dateISO: input.dateISO,
    startTime: input.startTime,
    endTime,

    notes: input.notes,

    updatedAt:
      FieldValue.serverTimestamp(),

    updatedBy: uid,
  });

  // ------------------------------------------------
  // ACTUALIZAR BLOQUEO COMPARTIDO
  // ------------------------------------------------

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return {
    success: true,

    appointmentId:
      input.appointmentId,

    dateISO: input.dateISO,
    startTime: input.startTime,
    endTime,
  };
}
