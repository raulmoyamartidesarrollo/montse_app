import {
  previewAppointment,
  previewAppointmentAvailability,
} from "./appointmentPreview";

import {
  isNewPatientAppointment,
  type AppointmentBookingPreviewInput,
} from "./appointmentPatientSelection";

import {
  validateClientCreationInput,
} from "../clients/clientValidation";

import {
  resolveAppointmentManagementRole,
} from "./appointmentAccess";

// ==================================================
// PREVISUALIZAR NUEVA RESERVA
// ==================================================

export async function previewAppointmentBooking(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  userRef: FirebaseFirestore.DocumentReference,
  uid: string,
  centerId: string,
  input: AppointmentBookingPreviewInput,
  now: Date = new Date()
) {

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
  // PACIENTE EXISTENTE
  // ------------------------------------------------

  if (!isNewPatientAppointment(input)) {

    return previewAppointment(
      transaction,
      centerRef,
      centerSnapshot,
      role,
      input,
      now
    );
  }

  // ------------------------------------------------
  // PACIENTE NUEVO
  // ------------------------------------------------

  validateClientCreationInput(
    input.newClient,
    "quick"
  );

  const availability =
    await previewAppointmentAvailability(
      transaction,
      centerRef,
      centerSnapshot,
      input,
      now
    );

  return {
    ...availability,
    clientId: null,
  };
}
