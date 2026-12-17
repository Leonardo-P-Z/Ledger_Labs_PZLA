const monthlyForm = document.querySelector("#monthly-form");
const monthlyMessage = document.querySelector("#monthly-message");
const monthlySubmit = document.querySelector("#monthly-submit");
const periodMonth = document.querySelector("#period-month");
const periodYear = document.querySelector("#period-year");
const extraordinaryForm = document.querySelector("#extraordinary-form");
const extraordinaryMessage = document.querySelector("#extraordinary-message");
const extraordinarySubmit = document.querySelector("#extraordinary-submit");
const memberSelect = document.querySelector("#extra-member");
const chargesBody = document.querySelector("#charges-table-body");
const chargesCount = document.querySelector("#charges-count");
const listMessage = document.querySelector("#list-message");
const refreshButton = document.querySelector("#refresh-charges");
const logoutButton = document.querySelector("#logout-button");

const currencyFormatter = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});

const dateFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric"
});

const statusLabels = {
  PENDIENTE: ["Pendiente", "status-pending"],
  PARCIAL: ["Parcial", "status-partial"],
  LIQUIDADO: ["Liquidado", "status-paid"]
};

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(value) {
  if (!value) {
    return "—";
  }
  const dateValue = value.includes("T") ? value : `${value}T00:00:00`;
  return dateFormatter.format(new Date(dateValue));
}

function setMessage(element, text, success = false) {
  element.textContent = text;
  element.classList.toggle("is-success", success);
}

function createTextCell(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) {
    cell.className = className;
  }
  return cell;
}

function renderCharges(charges) {
  chargesBody.replaceChildren();
  chargesCount.textContent = `${charges.length} cargos recientes`;

  if (charges.length === 0) {
    const row = document.createElement("tr");
    const cell = createTextCell("Aún no hay cargos registrados.", "empty-row");
    cell.colSpan = 7;
    row.append(cell);
    chargesBody.append(row);
    return;
  }

  for (const charge of charges) {
    const row = document.createElement("tr");
    const memberCell = document.createElement("td");
    const member = document.createElement("span");
    const memberName = document.createElement("strong");
    const memberNumber = document.createElement("small");
    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    const [statusLabel, statusClass] = statusLabels[charge.status] ?? ["Desconocido", ""];

    member.className = "charge-member";
    memberName.textContent = charge.member.name;
    memberNumber.textContent = charge.member.number || "Sin número de socio";
    member.append(memberName, memberNumber);
    memberCell.append(member);

    status.className = `charge-state ${statusClass}`.trim();
    status.textContent = statusLabel;
    statusCell.append(status);

    row.append(
      memberCell,
      createTextCell(charge.concept),
      createTextCell(charge.type === "CUOTA_MENSUAL" ? "Mensual" : "Extraordinario"),
      createTextCell(formatDate(charge.issuedAt)),
      createTextCell(formatCurrency(charge.amount)),
      createTextCell(formatCurrency(charge.balance), "charge-balance"),
      statusCell
    );
    chargesBody.append(row);
  }
}

async function loadMembers() {
  const response = await fetch("/api/members", {
    credentials: "same-origin",
    headers: { Accept: "application/json" }
  });

  if (response.status === 401) {
    window.location.replace("/login");
    return;
  }

  if (response.status === 403) {
    window.location.replace("/member");
    return;
  }

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "No se pudo cargar el padrón de socios.");
  }

  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "Todos los socios activos";
  memberSelect.replaceChildren(allOption);

  const activeMembers = result.members.filter((member) => member.active);
  for (const member of activeMembers) {
    const option = document.createElement("option");
    option.value = String(member.id);
    option.textContent = `${member.number} · ${member.name}`;
    memberSelect.append(option);
  }

  allOption.textContent = activeMembers.length
    ? `Todos los socios activos (${activeMembers.length})`
    : "No hay socios activos";
  memberSelect.disabled = activeMembers.length === 0;
}

async function loadCharges() {
  refreshButton.disabled = true;
  listMessage.textContent = "";

  try {
    const response = await fetch("/api/charges", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (response.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (response.status === 403) {
      window.location.replace("/member");
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "No se pudieron cargar los cargos.");
    }

    renderCharges(result.charges);
  } catch (error) {
    console.error("Could not load charges:", error);
    chargesCount.textContent = "Error al cargar";
    listMessage.textContent = error.message || "No se pudieron cargar los cargos.";
  } finally {
    refreshButton.disabled = false;
  }
}

monthlyForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(monthlyMessage, "");
  monthlySubmit.disabled = true;
  monthlySubmit.textContent = "Generando...";

  try {
    const response = await fetch("/api/charges/monthly", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        month: Number(periodMonth.value),
        year: Number(periodYear.value),
        dueDate: monthlyForm.elements.dueDate.value || null
      })
    });

    if (response.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (response.status === 403) {
      window.location.replace("/member");
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "No se pudieron generar las cuotas.");
    }

    const message = result.eligible === 0
      ? "No hay socios activos con una cuota mensual mayor a cero."
      : `Se generaron ${result.created} cuotas; ${result.skipped} ya existían para ese periodo.`;
    setMessage(monthlyMessage, message, true);
    await loadCharges();
  } catch (error) {
    console.error("Could not generate monthly charges:", error);
    setMessage(monthlyMessage, error.message || "No se pudieron generar las cuotas.");
  } finally {
    monthlySubmit.disabled = false;
    monthlySubmit.textContent = "Generar cuotas";
  }
});

extraordinaryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(extraordinaryMessage, "");
  extraordinarySubmit.disabled = true;
  extraordinarySubmit.textContent = "Asignando...";

  try {
    const response = await fetch("/api/charges/extraordinary", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        concept: extraordinaryForm.elements.concept.value,
        amount: extraordinaryForm.elements.amount.value,
        memberId: memberSelect.value,
        dueDate: extraordinaryForm.elements.dueDate.value || null
      })
    });

    if (response.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (response.status === 403) {
      window.location.replace("/member");
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "No se pudo asignar el cargo.");
    }

    setMessage(
      extraordinaryMessage,
      `Cargo asignado a ${result.created} ${result.created === 1 ? "socio" : "socios"}.`,
      true
    );
    extraordinaryForm.reset();
    memberSelect.value = "all";
    await loadCharges();
  } catch (error) {
    console.error("Could not assign extraordinary charge:", error);
    setMessage(extraordinaryMessage, error.message || "No se pudo asignar el cargo.");
  } finally {
    extraordinarySubmit.disabled = false;
    extraordinarySubmit.textContent = "Asignar cargo";
  }
});

refreshButton.addEventListener("click", loadCharges);

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;

  try {
    const response = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin"
    });

    if (!response.ok) {
      throw new Error(`Logout failed (${response.status}).`);
    }

    window.location.replace("/login");
  } catch (error) {
    console.error("Logout request failed:", error);
    logoutButton.disabled = false;
    logoutButton.textContent = "Error al cerrar sesión";
  }
});

const now = new Date();
periodMonth.value = String(now.getMonth() + 1);
periodYear.value = String(now.getFullYear());

loadMembers().catch((error) => {
  console.error("Could not initialize charge page:", error);
  memberSelect.disabled = true;
  setMessage(extraordinaryMessage, error.message || "No se pudo cargar el padrón de socios.");
});
loadCharges();
