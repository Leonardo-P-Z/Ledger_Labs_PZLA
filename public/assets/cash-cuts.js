const cashCutForm = document.querySelector("#cash-cut-form");
const startDateInput = document.querySelector("#cash-cut-start");
const endDateInput = document.querySelector("#cash-cut-end");
const runButton = document.querySelector("#run-cash-cut");
const exportButton = document.querySelector("#export-cash-cut");
const message = document.querySelector("#cash-cut-message");
const incomeBody = document.querySelector("#cash-cut-income-body");
const expenseBody = document.querySelector("#cash-cut-expense-body");
const incomeMethods = document.querySelector("#income-methods");
const logoutButton = document.querySelector("#logout-button");
const currencyFormatter = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});
const dateOnlyFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric"
});
const dateFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit"
});

let currentReport = null;
let requestSequence = 0;

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return dateOnlyFormatter.format(new Date(`${value}T12:00:00`));
  }
  return dateFormatter.format(new Date(value));
}

function localDateValue(date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function setMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("cash-cut-message-error", isError);
}

function createTextCell(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) {
    cell.className = className;
  }
  return cell;
}

function showEmptyRow(body, columns, text) {
  const row = document.createElement("tr");
  const cell = createTextCell(text, "empty-row");
  cell.colSpan = columns;
  row.append(cell);
  body.replaceChildren(row);
}

function redirectForAuth(response) {
  if (response.status === 401) {
    window.location.replace("/login");
    return true;
  }

  if (response.status === 403) {
    window.location.replace("/member");
    return true;
  }

  return false;
}

function renderSummary(report) {
  document.querySelector("#opening-balance").textContent = formatCurrency(report.summary.openingBalance);
  document.querySelector("#period-income").textContent = formatCurrency(report.summary.income);
  document.querySelector("#period-expenses").textContent = formatCurrency(report.summary.expenses);
  document.querySelector("#period-net").textContent = formatCurrency(report.summary.netChange);
  document.querySelector("#closing-balance").textContent = formatCurrency(report.summary.closingBalance);

  incomeMethods.replaceChildren();
  const methodLabels = {
    EFECTIVO: "Efectivo",
    TRANSFERENCIA: "Transferencia",
    TARJETA: "Tarjeta"
  };
  const receivedMethods = new Set(report.incomeByMethod.map((item) => item.method));
  const allMethods = ["EFECTIVO", "TRANSFERENCIA", "TARJETA"];

  for (const method of allMethods) {
    const result = report.incomeByMethod.find((item) => item.method === method);
    const card = document.createElement("div");
    const label = document.createElement("span");
    const amount = document.createElement("strong");
    const receiptCount = document.createElement("small");

    card.className = "method-total";
    label.textContent = methodLabels[method];
    amount.textContent = formatCurrency(result?.amount || "0");
    receiptCount.textContent = `${result?.receipts || 0} recibos`;
    card.append(label, amount, receiptCount);
    incomeMethods.append(card);
  }

  if (receivedMethods.size === 0) {
    incomeMethods.setAttribute("aria-label", "No se recibieron pagos en el periodo.");
  } else {
    incomeMethods.removeAttribute("aria-label");
  }
}

function renderIncomes(incomes) {
  document.querySelector("#cash-cut-income-count").textContent = `${incomes.length} aplicaciones de pago`;

  if (incomes.length === 0) {
    showEmptyRow(incomeBody, 6, "No se registraron ingresos en este periodo.");
    return;
  }

  incomeBody.replaceChildren();
  const methodLabels = {
    EFECTIVO: "Efectivo",
    TRANSFERENCIA: "Transferencia",
    TARJETA: "Tarjeta"
  };

  for (const income of incomes) {
    const row = document.createElement("tr");
    const memberCell = document.createElement("td");
    const member = document.createElement("span");
    const memberName = document.createElement("strong");
    const memberNumber = document.createElement("small");

    member.className = "charge-member";
    memberName.textContent = income.memberName;
    memberNumber.textContent = income.memberNumber || "Sin número de socio";
    member.append(memberName, memberNumber);
    memberCell.append(member);

    row.append(
      createTextCell(formatDate(income.date)),
      createTextCell(`REC-${income.receiptId}`),
      memberCell,
      createTextCell(income.concept),
      createTextCell(methodLabels[income.method] || income.method),
      createTextCell(formatCurrency(income.amount), "income-amount")
    );
    incomeBody.append(row);
  }
}

function renderExpenses(expenses) {
  document.querySelector("#cash-cut-expense-count").textContent = `${expenses.length} egresos registrados`;

  if (expenses.length === 0) {
    showEmptyRow(expenseBody, 6, "No se registraron egresos en este periodo.");
    return;
  }

  expenseBody.replaceChildren();
  for (const expense of expenses) {
    const row = document.createElement("tr");
    row.append(
      createTextCell(formatDate(expense.date)),
      createTextCell(expense.concept),
      createTextCell(expense.category),
      createTextCell(expense.reference || "—"),
      createTextCell(expense.registeredBy),
      createTextCell(formatCurrency(expense.amount), "expense-amount")
    );
    expenseBody.append(row);
  }
}

function clearReport() {
  for (const selector of [
    "#opening-balance",
    "#period-income",
    "#period-expenses",
    "#period-net",
    "#closing-balance"
  ]) {
    document.querySelector(selector).textContent = "—";
  }
  incomeMethods.replaceChildren();
  incomeBody.replaceChildren();
  expenseBody.replaceChildren();
}

async function loadCashCut() {
  const requestId = ++requestSequence;
  runButton.disabled = true;
  exportButton.disabled = true;
  setMessage("");

  try {
    const query = new URLSearchParams({
      startDate: startDateInput.value,
      endDate: endDateInput.value
    });
    const response = await fetch(`/api/cash-cuts?${query}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudo generar el corte de caja.");
    }

    if (requestId !== requestSequence) {
      return;
    }

    currentReport = result;
    renderSummary(result);
    renderIncomes(result.incomes);
    renderExpenses(result.expenses);
    exportButton.disabled = false;
  } catch (error) {
    if (requestId !== requestSequence) {
      return;
    }

    console.error("Could not load cash-cut report:", error);
    currentReport = null;
    clearReport();
    setMessage(error.message || "No se pudo generar el corte de caja.", true);
    showEmptyRow(incomeBody, 6, "No se pudo cargar el detalle de ingresos.");
    showEmptyRow(expenseBody, 6, "No se pudo cargar el detalle de egresos.");
  } finally {
    if (requestId === requestSequence) {
      runButton.disabled = false;
    }
  }
}

function csvCell(value, userControlled = false) {
  let text = String(value ?? "");
  if (userControlled && /^[\t\r\n ]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv() {
  if (!currentReport) {
    return;
  }

  const { period, summary, incomes, expenses, incomeByMethod } = currentReport;
  const rows = [
    { values: ["Corte de caja"] },
    { values: ["Desde", period.startDate, "Hasta", period.endDate] },
    { values: [] },
    { values: ["Resumen"] },
    { values: ["Saldo inicial", summary.openingBalance] },
    { values: ["Ingresos del periodo", summary.income] },
    { values: ["Egresos del periodo", summary.expenses] },
    { values: ["Flujo neto", summary.netChange] },
    { values: ["Saldo final", summary.closingBalance] },
    { values: [] },
    { values: ["Ingresos por método"] },
    { values: ["Método", "Recibos", "Monto"] },
    ...incomeByMethod.map((item) => ({ values: [item.method, item.receipts, item.amount] })),
    { values: [] },
    { values: ["Detalle de ingresos"] },
    { values: ["Fecha", "Recibo", "Número de socio", "Socio", "Concepto", "Método", "Monto aplicado"] },
    ...incomes.map((item) => ({
      values: [
        formatDate(item.date),
        `REC-${item.receiptId}`,
        item.memberNumber || "",
        item.memberName,
        item.concept,
        item.method,
        item.amount
      ],
      controlledColumns: [2, 3, 4]
    })),
    { values: [] },
    { values: ["Detalle de egresos"] },
    { values: ["Fecha", "Concepto", "Categoría", "Referencia", "Registrado por", "Monto"] },
    ...expenses.map((item) => ({
      values: [
        formatDate(item.date),
        item.concept,
        item.category,
        item.reference || "",
        item.registeredBy,
        item.amount
      ],
      controlledColumns: [1, 2, 3, 4]
    }))
  ];
  const csv = rows.map((row) => row.values.map((value, columnIndex) => (
    csvCell(value, row.controlledColumns?.includes(columnIndex) || false)
  )).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `corte-caja-${period.startDate}-a-${period.endDate}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

cashCutForm.addEventListener("submit", (event) => {
  event.preventDefault();
  loadCashCut();
});

exportButton.addEventListener("click", downloadCsv);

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

const today = new Date();
const todayValue = localDateValue(today);
startDateInput.max = todayValue;
endDateInput.max = todayValue;
endDateInput.value = todayValue;
startDateInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
loadCashCut();
