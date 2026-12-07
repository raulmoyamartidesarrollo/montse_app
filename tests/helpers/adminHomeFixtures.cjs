function appointment(overrides = {}) {
  return {
    appointmentId: "appointment-001",
    patientName: "Paciente Prueba",
    serviceName: "Fisioterapia",
    dateISO: "2026-12-08",
    startTime: "10:00",
    endTime: "11:00",
    durationMinutes: 60,
    status: "confirmed",
    ...overrides,
  };
}

function ownerResponse() {
  return {
    success: true,
    timezone: "Europe/Madrid",
    calculatedAt: "2026-12-07T08:00:00.000Z",
    dateISO: "2026-12-07",

    center: {
      name: "MA Fisioterapia",
    },

    permissions: {
      canViewCenterMetrics: true,
      canViewTestAppointments: true,
      canViewTestMetrics: true,
    },

    metrics: {
      appointmentsToday: 2,
      pendingToday: 1,
      completedToday: 0,

      occupancy: {
        percentage: 25,
        bookableMinutes: 480,
        occupiedMinutes: 120,
        status: "open",
      },
    },

    upcoming: {
      fromDateISO: "2026-12-08",
      toDateISO: "2027-01-06",
      appointments: [appointment()],
    },
  };
}

function unavailableOccupancy(status) {
  return {
    percentage: null,
    bookableMinutes: null,
    occupiedMinutes: null,
    status,
  };
}

function developerResponse() {
  const data = ownerResponse();

  data.permissions.canViewCenterMetrics = false;

  data.metrics = {
    appointmentsToday: 0,
    pendingToday: 0,
    completedToday: 0,
    occupancy: {
      percentage: 0,
      bookableMinutes: 480,
      occupiedMinutes: 0,
      status: "open",
    },
  };

  return data;
}

module.exports = {
  appointment,
  ownerResponse,
  developerResponse,
  unavailableOccupancy,
};
