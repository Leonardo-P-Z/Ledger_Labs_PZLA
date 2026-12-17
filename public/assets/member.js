const logoutButton = document.querySelector("#logout-button");
const memberName = document.querySelector("#member-name");
const memberNumber = document.querySelector("#member-number");
const memberFirstName = document.querySelector("#member-first-name");
const statementMessage = document.querySelector("#statement-message");
const outstandingBalance = document.querySelector("#outstanding-balance");
const totalPaid = document.querySelector("#total-paid");
const pendingCount = document.querySelector("#pending-count");
const chargeCount = document.querySelector("#charge-count");
const chargesBody = document.querySelector("#charges-body");
const paymentsBody = document.querySelector("#payments-body");

const currencyFormatter = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});

const dateFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric"
});

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(value) {
  const dateValue = value.includes("T") ? value : `${value}T00:00:00`;
  return dateFormatter.format(new Date(dateValue));
}

function createCell(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) {
    cell.className = className;
  }
  return cell;
}

function renderCharges(charges) {
  chargesBody.replaceChildren();

  if (charges.length === 0) {
    const row = document.createElement("tr");
    const cell = createCell("No tienes cargos asignados.", "empty-row");
    cell.colSpan = 6;
    row.append(cell);
    chargesBody.append(row);
    return;
  }

  for (const charge of charges) {
    const row = document.createElement("tr");
    const conceptCell = document.createElement("td");
    const concept = document.createElement("span");
    const name = document.createElement("strong");
    const type = document.createElement("small");
    const statusCell = document.createElement("td");
    const status = document.createElement("span");
    const statusLabels = {
      PENDIENTE: ["Pendiente", "status-pending"],
      PARCIAL: ["Parcial", "status-partial"],
      LIQUIDADO: ["Liquidado", "status-paid"]
    };
    const [label, statusClass] = statusLabels[charge.estatus] ?? ["Desconocido", ""];

    concept.className = "charge-concept";
    name.textContent = charge.concepto;
    type.textContent = charge.tipo_cargo === "CUOTA_MENSUAL"
      ? "Cuota ordinaria"
      : "Cargo extraordinario";
    concept.append(name, type);
    conceptCell.append(concept);

    status.className = `charge-status ${statusClass}`.trim();
    status.textContent = label;
    statusCell.append(status);

    row.append(
      conceptCell,
      createCell(formatDate(charge.fecha_emision)),
      statusCell,
      createCell(formatCurrency(charge.monto_total)),
      createCell(formatCurrency(charge.monto_pagado)),
      createCell(formatCurrency(charge.saldo_pendiente), "amount-owed")
    );
    chargesBody.append(row);
  }
}

function renderPayments(payments) {
  paymentsBody.replaceChildren();

  if (payments.length === 0) {
    const row = document.createElement("tr");
    const cell = createCell("Aún no tienes pagos registrados.", "empty-row");
    cell.colSpan = 5;
    row.append(cell);
    paymentsBody.append(row);
    return;
  }

  for (const payment of payments) {
    const row = document.createElement("tr");
    const applications = payment.aplicaciones
      .map((application) => `${application.concepto}: ${formatCurrency(application.monto_abonado)}`)
      .join(", ");

    row.append(
      createCell(`REC-${payment.id_pago}`),
      createCell(formatDate(payment.fecha_pago)),
      createCell(applications || "Aplicación no disponible"),
      createCell(payment.metodo_pago),
      createCell(formatCurrency(payment.monto_total_recibido), "payment-amount")
    );
    paymentsBody.append(row);
  }
}

async function loadStatement() {
  statementMessage.classList.remove("is-error");
  statementMessage.textContent = "Cargando tu estado de cuenta...";

  try {
    const response = await fetch("/api/member/statement", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (response.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (response.status === 403) {
      window.location.replace("/");
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "No se pudo cargar tu estado de cuenta.");
    }

    const { member, summary, charges, payments } = result;
    memberName.textContent = member.name;
    memberNumber.textContent = member.number ? `Socio ${member.number}` : "";
    memberFirstName.textContent = member.name.trim().split(/\s+/)[0];
    outstandingBalance.textContent = formatCurrency(summary.outstanding_balance);
    totalPaid.textContent = formatCurrency(summary.total_paid);
    pendingCount.textContent = String(summary.pending_count + summary.partial_count);
    chargeCount.textContent =
      `${summary.pending_count} pendientes · ${summary.partial_count} parciales · ${summary.charge_count} cargos`;
    renderCharges(charges);
    renderPayments(payments);
    statementMessage.textContent = charges.length === 0 && payments.length === 0
      ? "Todavía no hay movimientos registrados en tu cuenta."
      : "";
  } catch (error) {
    console.error("Could not load member statement:", error);
    statementMessage.classList.add("is-error");
    statementMessage.textContent = error.message || "No se pudo cargar tu estado de cuenta.";
  }
}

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

loadStatement();
