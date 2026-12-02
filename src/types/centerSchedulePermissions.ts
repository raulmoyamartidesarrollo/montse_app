// ==================================================
// PERMISOS DE GESTIÓN DE HORARIOS DEL CENTRO
// ==================================================

export interface CenterSchedulePermissions {
  readonly canWriteSchedules: boolean;
  readonly canReadPrivateReasons: boolean;
}

// ==================================================
// PERMISOS RESTRICTIVOS POR DEFECTO
// ==================================================

export const DEFAULT_CENTER_SCHEDULE_PERMISSIONS:
  CenterSchedulePermissions = Object.freeze({
    canWriteSchedules: false,
    canReadPrivateReasons: false,
  });

// ==================================================
// VALIDAR PERMISOS RECIBIDOS DEL BACKEND
// ==================================================

export function isCenterSchedulePermissions(
  value: unknown
): value is CenterSchedulePermissions {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const permissions =
    value as Record<string, unknown>;

  return (
    Object.prototype.hasOwnProperty.call(
      permissions,
      'canWriteSchedules'
    ) &&
    Object.prototype.hasOwnProperty.call(
      permissions,
      'canReadPrivateReasons'
    ) &&
    typeof permissions.canWriteSchedules === 'boolean' &&
    typeof permissions.canReadPrivateReasons === 'boolean'
  );
}
