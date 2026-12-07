import { HttpsError } from "firebase-functions/v2/https";

import {
  FieldPath,
} from "firebase-admin/firestore";

import {
  type AppointmentDateQuery,
  validateAppointmentDateQuery,
  generateAppointmentQueryDates,
} from "./appointmentQuery";

import {
  serializeAvailabilityWeeklySchedule,
  serializeAvailabilitySpecialSchedule,
  serializeAvailabilityVacation,
  serializeAvailabilityAppointment,
  type AvailabilityWeeklySchedule,
} from "./appointmentSerializers";

import {
  calculateDayAvailability,
  type AvailabilitySpecialSchedule,
  type AvailabilityVacation,
  type AvailabilityAppointment,
  type AvailabilityDay,
} from "./appointmentAvailability";

// ==================================================
// TIPOS
// ==================================================

export interface CenterAvailabilityData
  extends AvailabilityWeeklySchedule {
  specialSchedules: AvailabilitySpecialSchedule[];
  vacations: AvailabilityVacation[];
  appointments: AvailabilityAppointment[];

  appointmentClientIds?: ReadonlyMap<string, unknown>;
}

/**
 * Limites opcionales de lectura.
 *
 * Si no se indican, se conserva el comportamiento
 * original del repositorio de disponibilidad.
 */
export interface CenterAvailabilityReadOptions {
  maxAppointmentDocuments?: number;

  includeAppointmentClientIds?: boolean;
}

// ==================================================
// RECUPERAR DATOS DE DISPONIBILIDAD
// ==================================================

/**
 * Recupera los datos necesarios para calcular
 * la disponibilidad dentro de una transacción.
 *
 * El documento del centro debe haberse leído
 * previamente dentro de la misma transacción.
 *
 * Los permisos deben comprobarse antes de llamar
 * a esta función.
 *
 * No realiza escrituras en Firestore.
 */
export async function readCenterAvailabilityData(
  transaction: FirebaseFirestore.Transaction,
  centerRef: FirebaseFirestore.DocumentReference,
  centerSnapshot: FirebaseFirestore.DocumentSnapshot,
  input: AppointmentDateQuery,
  options: CenterAvailabilityReadOptions = {}
): Promise<CenterAvailabilityData> {

  const maxAppointmentDocuments =
    options.maxAppointmentDocuments;

  if (
    maxAppointmentDocuments !== undefined &&
    (
      !Number.isSafeInteger(maxAppointmentDocuments) ||
      maxAppointmentDocuments < 1 ||
      maxAppointmentDocuments >= Number.MAX_SAFE_INTEGER
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "El limite de documentos de citas no es valido."
    );
  }

  const query =
    validateAppointmentDateQuery(input);

  const {
    fromDateISO,
    toDateISO,
  } = query;

  // ------------------------------------------------
  // VALIDAR DOCUMENTO DEL CENTRO
  // ------------------------------------------------

  const centerData =
    centerSnapshot.data();

  if (
    !centerSnapshot.exists ||
    !centerData ||
    centerSnapshot.ref.path !== centerRef.path
  ) {
    throw new HttpsError(
      "failed-precondition",
      "El centro no está disponible."
    );
  }

  // ------------------------------------------------
  // HORARIO SEMANAL
  // ------------------------------------------------

  const weeklySchedule =
    serializeAvailabilityWeeklySchedule(
      centerData.schedule
    );

  // ------------------------------------------------
  // CONSULTA DE HORARIOS ESPECIALES
  // ------------------------------------------------

  const specialSchedulesQuery = centerRef
    .collection("specialSchedules")
    .where(
      FieldPath.documentId(),
      ">=",
      fromDateISO
    )
    .where(
      FieldPath.documentId(),
      "<=",
      toDateISO
    )
    .orderBy(
      FieldPath.documentId(),
      "asc"
    );

  // ------------------------------------------------
  // CONSULTA DE VACACIONES
  // ------------------------------------------------

  const vacationsQuery = centerRef
    .collection("vacations")
    .where(
      "startDateISO",
      "<=",
      toDateISO
    )
    .where(
      "endDateISO",
      ">=",
      fromDateISO
    )
    .orderBy(
      "startDateISO",
      "asc"
    )
    .orderBy(
      "endDateISO",
      "asc"
    );

  // ------------------------------------------------
  // CONSULTA DE CITAS
  // ------------------------------------------------

  const baseAppointmentsQuery = centerRef
    .collection("appointments")
    .where(
      "dateISO",
      ">=",
      fromDateISO
    )
    .where(
      "dateISO",
      "<=",
      toDateISO
    )
    .orderBy(
      "dateISO",
      "asc"
    )
    .select(
      "dateISO",
      "startTime",
      "endTime",
      "status",
      "deleted",
      ...(options.includeAppointmentClientIds
        ? ["clientId"]
        : [])
    );

  const appointmentsQuery =
    maxAppointmentDocuments === undefined
      ? baseAppointmentsQuery
      : baseAppointmentsQuery.limit(
          maxAppointmentDocuments + 1
        );

  // ------------------------------------------------
  // RECUPERAR DOCUMENTOS
  // ------------------------------------------------

  const [
    specialSchedulesSnapshot,
    vacationsSnapshot,
    appointmentsSnapshot,
  ] = await Promise.all([
    transaction.get(specialSchedulesQuery),
    transaction.get(vacationsQuery),
    transaction.get(appointmentsQuery),
  ]);

  // ------------------------------------------------
  // COMPROBAR LIMITE DE DOCUMENTOS
  // ------------------------------------------------

  if (
    maxAppointmentDocuments !== undefined &&
    appointmentsSnapshot.docs.length >
      maxAppointmentDocuments
  ) {
    throw new HttpsError(
      "resource-exhausted",
      "Se ha superado el limite de citas de la consulta."
    );
  }

  // ------------------------------------------------
  // VALIDAR Y SERIALIZAR
  // ------------------------------------------------

  const specialSchedules =
    specialSchedulesSnapshot.docs.map(
      serializeAvailabilitySpecialSchedule
    );

  const vacations =
    vacationsSnapshot.docs.map(
      serializeAvailabilityVacation
    );

  const appointments =
    appointmentsSnapshot.docs.map(
      serializeAvailabilityAppointment
    );

  // ------------------------------------------------
  // COMPROBAR INTEGRIDAD DE VACACIONES
  // ------------------------------------------------

  for (
    let index = 1;
    index < vacations.length;
    index++
  ) {
    const previous =
      vacations[index - 1];

    const current =
      vacations[index];

    if (
      current.startDateISO <=
      previous.endDateISO
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Existen periodos de vacaciones solapados."
      );
    }
  }

  // ------------------------------------------------
  // RESULTADO
  // ------------------------------------------------

  return {
    ...weeklySchedule,
    specialSchedules,
    vacations,
    appointments,

    ...(options.includeAppointmentClientIds
      ? {
          appointmentClientIds: new Map(
            appointmentsSnapshot.docs.map(
              (document) => [
                document.id,
                document.data().clientId,
              ]
            )
          ),
        }
      : {}),
  };
}

// ==================================================
// CALCULAR DISPONIBILIDAD DEL INTERVALO
// ==================================================

/**
 * Calcula todos los días solicitados utilizando
 * los datos recuperados previamente.
 *
 * Utiliza la misma referencia temporal para
 * todos los días de la consulta.
 */
export function calculateCenterAvailabilityRange(
  data: CenterAvailabilityData,
  input: AppointmentDateQuery,
  now: Date = new Date()
): AvailabilityDay[] {

  const dates =
    generateAppointmentQueryDates(input);

  return dates.map((dateISO) =>
    calculateDayAvailability(
      {
        dateISO,

        weeklyConfigured:
          data.weeklyConfigured,

        weekly:
          data.weekly,

        specialSchedules:
          data.specialSchedules,

        vacations:
          data.vacations,

        appointments:
          data.appointments,
      },
      now
    )
  );
}
