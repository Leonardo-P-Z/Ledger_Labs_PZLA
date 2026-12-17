const logoutButton = document.querySelector("#logout-button");
const profileName = document.querySelector("#profile-name");
const profileRole = document.querySelector("#profile-role");
const topbarAvatar = document.querySelector("#topbar-avatar");
const dashboardMessage = document.querySelector("#dashboard-message");
const currencyFormatter = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});
const dateFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric"
});
const monthLabels = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function initials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(value) {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  return dateFormatter.format(date);
}

function setTrend(valueId, noteId, currentValue, previousValue, increasesAreGood) {
  const valueElement = document.querySelector(valueId);
  const noteElement = document.querySelector(noteId);
  const current = Number(currentValue);
  const previous = Number(previousValue);

  if (previous === 0) {
    valueElement.className = "trend-neutral";
    valueElement.textContent = current === 0 ? "—" : "Nuevo";
    noteElement.textContent = current === 0
      ? "sin movimientos el mes pasado"
      : "sin base de comparación";
    return;
  }

  const change = ((current - previous) / previous) * 100;
  const roundedChange = Math.abs(change).toFixed(1);
  const increasesAreFavorable = change > 0 && increasesAreGood;
  const decreasesAreFavorable = change < 0 && !increasesAreGood;

  valueElement.className = change === 0
    ? "trend-neutral"
    : increasesAreFavorable || decreasesAreFavorable
      ? "trend-positive"
      : "trend-negative";
  valueElement.textContent = `${change > 0 ? "↗" : change < 0 ? "↘" : "→"} ${roundedChange}%`;
  noteElement.textContent = "respecto al mes pasado";
}

function formatAxisValue(value) {
  if (value >= 1000000) {
    return `$${Number((value / 1000000).toFixed(1))} M`;
  }
  if (value >= 1000) {
    return `$${Number((value / 1000).toFixed(1))} mil`;
  }
  return `$${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(value)}`;
}

function niceAxisMaximum(value) {
  if (value <= 0) {
    return 100;
  }

  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const multiplier = normalized <= 1
    ? 1
    : normalized <= 2
      ? 2
      : normalized <= 5
        ? 5
        : 10;

  return multiplier * magnitude;
}

function renderCashflow(cashflow, year, currentMonth) {
  const chart = document.querySelector("#cashflow-chart");
  const chartGrid = chart.querySelector(".chart-grid");
  const chartBars = document.querySelector("#cashflow-bars");
  const maximum = niceAxisMaximum(Math.max(
    0,
    ...cashflow.map((month) => Math.max(Number(month.income), Number(month.expenses)))
  ));

  chartGrid.replaceChildren();
  for (let tick = 4; tick >= 0; tick -= 1) {
    const label = document.createElement("span");
    label.textContent = formatAxisValue(maximum * tick / 4);
    chartGrid.append(label);
  }

  chartBars.replaceChildren();
  for (const month of cashflow) {
    const group = document.createElement("div");
    const incomeBar = document.createElement("i");
    const expenseBar = document.createElement("i");
    const label = document.createElement("span");
    const income = Number(month.income);
    const expenses = Number(month.expenses);

    group.className = `bar-group${month.month === currentMonth ? " is-current" : ""}`;
    incomeBar.className = "bar income";
    incomeBar.style.setProperty("--height", `${income / maximum * 100}%`);
    expenseBar.className = "bar expense";
    expenseBar.style.setProperty("--height", `${expenses / maximum * 100}%`);
    label.textContent = monthLabels[month.month - 1];
    group.append(incomeBar, expenseBar, label);
    chartBars.append(group);
  }

  chart.setAttribute("aria-label", `Ingresos y egresos mensuales de ${year}, en pesos mexicanos`);
  document.querySelector("#cashflow-period").textContent = `Ingresos y egresos durante ${year}`;
  document.querySelector("#cashflow-year").textContent = String(year);
}

function renderDues(dues) {
  const monthDate = new Date(Date.UTC(dues.year, dues.month - 1, 1));
  const monthName = new Intl.DateTimeFormat("es-MX", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(monthDate);
  const expected = Number(dues.expected);
  const collected = Number(dues.collected);
  const percentage = expected > 0 ? Math.min(100, Math.round(collected / expected * 100)) : 0;
  const progress = document.querySelector("#dues-progress");

  document.querySelector("#dues-period").textContent = `Periodo: ${monthName}`;
  document.querySelector("#dues-collected").textContent = formatCurrency(dues.collected);
  document.querySelector("#dues-expected").textContent = formatCurrency(dues.expected);
  document.querySelector("#dues-progress-bar").style.width = `${percentage}%`;
  progress.setAttribute("aria-valuenow", String(percentage));
  document.querySelector("#dues-progress-caption").textContent = expected > 0
    ? `${percentage}% recaudado este mes`
    : "Aún no se han generado cuotas mensuales para este periodo.";
  document.querySelector("#dues-paid-count").textContent = `${dues.paidMembers} socios`;
  document.querySelector("#dues-partial-count").textContent = `${dues.partialMembers} socios`;
  document.querySelector("#dues-pending-count").textContent = `${dues.pendingMembers} socios`;
}

function createTextCell(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) {
    cell.className = className;
  }
  return cell;
}

function renderMovements(movements) {
  const body = document.querySelector("#movements-body");
  body.replaceChildren();

  if (movements.length === 0) {
    const row = document.createElement("tr");
    const cell = createTextCell("Aún no hay movimientos registrados.", "empty-row");
    cell.colSpan = 6;
    row.append(cell);
    body.append(row);
    return;
  }

  const methodLabels = {
    EFECTIVO: "Efectivo",
    TRANSFERENCIA: "Transferencia",
    TARJETA: "Tarjeta"
  };

  for (const movement of movements) {
    const row = document.createElement("tr");
    const movementCell = document.createElement("td");
    const icon = document.createElement("span");
    const name = document.createElement("span");
    const concept = document.createElement("strong");
    const detail = document.createElement("small");
    const methodCell = document.createElement("td");
    const methodBadge = document.createElement("span");
    const statusCell = document.createElement("td");
    const statusBadge = document.createElement("span");
    const income = movement.type === "INGRESO";

    icon.className = `transaction-icon ${income ? "transaction-income" : "transaction-expense"}`;
    icon.textContent = income ? "↙" : "↗";
    name.className = "transaction-name";
    concept.textContent = movement.concept;
    detail.textContent = movement.detail;
    name.append(concept, detail);
    movementCell.append(icon, name);
    methodBadge.className = "payment-method";
    methodBadge.textContent = methodLabels[movement.method] || "—";
    methodCell.append(methodBadge);
    statusBadge.className = "status-badge status-recorded";
    statusBadge.textContent = "Registrado";
    statusCell.append(statusBadge);

    row.append(
      movementCell,
      createTextCell(movement.category),
      createTextCell(formatDate(movement.date)),
      methodCell,
      statusCell,
      createTextCell(
        `${income ? "+" : "−"}${formatCurrency(movement.amount)}`,
        `amount-column ${income ? "amount-positive" : "amount-negative"}`
      )
    );
    body.append(row);
  }
}

async function loadCurrentUser() {
  const response = await fetch("/api/auth/me", {
    credentials: "same-origin",
    headers: { Accept: "application/json" }
  });

  if (response.status === 401) {
    window.location.replace("/login");
    return;
  }

  if (!response.ok) {
    throw new Error(`Could not load current user (${response.status}).`);
  }

  const { user } = await response.json();
  profileName.textContent = user.name;
  profileRole.textContent = "Administrador";
  topbarAvatar.textContent = initials(user.name);
}

async function loadDashboard() {
  const response = await fetch("/api/dashboard", {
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
    throw new Error(result.error || "No se pudieron cargar los datos financieros.");
  }

  const { summary, dues } = result;
  document.querySelector("#dashboard-date").textContent = new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(new Date(result.generatedAt)).toLocaleUpperCase("es-MX");
  document.querySelector("#available-funds").textContent = formatCurrency(summary.availableFunds);
  document.querySelector("#income-this-month").textContent = formatCurrency(summary.incomeThisMonth);
  document.querySelector("#expenses-this-month").textContent = formatCurrency(summary.expensesThisMonth);
  document.querySelector("#active-members").textContent = summary.activeMembers;
  document.querySelector("#new-members").textContent = summary.newMembersThisSemester;
  setTrend("#income-trend", "#income-trend-note", summary.incomeThisMonth, summary.incomeLastMonth, true);
  setTrend("#expenses-trend", "#expenses-trend-note", summary.expensesThisMonth, summary.expensesLastMonth, false);

  renderCashflow(result.cashflow, dues.year, dues.month);
  renderDues(dues);
  renderMovements(result.movements);
  dashboardMessage.classList.remove("is-error");
  dashboardMessage.textContent = `Datos actualizados ${new Intl.DateTimeFormat("es-MX", {
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(result.generatedAt))}.`;
}

function showDashboardError(error) {
  console.error("Could not load dashboard data:", error);
  dashboardMessage.classList.add("is-error");
  dashboardMessage.textContent = error.message || "No se pudieron cargar los datos financieros.";
  for (const selector of [
    "#available-funds",
    "#income-this-month",
    "#expenses-this-month",
    "#active-members",
    "#dues-collected",
    "#dues-expected"
  ]) {
    document.querySelector(selector).textContent = "—";
  }

  const row = document.createElement("tr");
  const cell = createTextCell("No fue posible cargar los movimientos.", "empty-row");
  cell.colSpan = 6;
  row.append(cell);
  document.querySelector("#movements-body").replaceChildren(row);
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

loadCurrentUser().catch((error) => {
  console.error("Could not load the signed-in user:", error);
  window.location.replace("/login");
});
loadDashboard().catch(showDashboardError);
