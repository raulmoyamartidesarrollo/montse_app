import type {
  FullCenterAppointment,
} from '../types/centerAppointments';

// ==================================================
// ACCIONES CLINICAS DISPONIBLES
// ==================================================

export type AppointmentClinicalAction =
  | {
      type: 'create';
      clientId: string;
      appointmentId: string;
      dateISO: string;
    }
  | {
      type: 'view';
      clientId: string;
      appointmentId: string;
      episodeId: string;
      sessionId: string;
    }
  | {
      type: 'unavailable';
    };

// ==================================================
// RESOLVER ACCION CLINICA
// ==================================================

export function resolveAppointmentClinicalAction(
  appointment: FullCenterAppointment
): AppointmentClinicalAction {

  if (
    appointment.visibility !== 'full' ||
    appointment.deleted
  ) {
    return {
      type: 'unavailable',
    };
  }

  const episodeId =
    appointment.clinicalEpisodeId;

  const sessionId =
    appointment.clinicalSessionId;

  // Una vinculacion existente tiene prioridad.

  if (episodeId && sessionId) {

    return {
      type: 'view',
      clientId: appointment.clientId,
      appointmentId: appointment.id,
      episodeId,
      sessionId,
    };
  }

  // Una vinculacion parcial no permite crear
  // otra sesion hasta resolver la inconsistencia.

  if (
    episodeId !== null ||
    sessionId !== null
  ) {
    return {
      type: 'unavailable',
    };
  }

  // Solo las citas en curso o finalizadas
  // permiten registrar una nueva sesion.

  if (
    appointment.status !== 'in_progress' &&
    appointment.status !== 'completed'
  ) {
    return {
      type: 'unavailable',
    };
  }

  return {
    type: 'create',
    clientId: appointment.clientId,
    appointmentId: appointment.id,
    dateISO: appointment.dateISO,
  };
}
