const expenseForm = document.querySelector("#expense-form");
const expenseMessage = document.querySelector("#expense-message");
const expenseSubmit = document.querySelector("#expense-submit");
const expenseDate = document.querySelector("#expense-date");
const expensesBody = document.querySelector("#expenses-table-body");
const expensesCount = document.querySelector("#expenses-count");
const expensesListMessage = document.querySelector("#expenses-list-message");
const refreshButton = document.querySelector("#refresh-expenses");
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

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatDate(value) {
  const date = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  return dateFormatter.format(date);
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

function renderExpenses(expenses) {
  expensesBody.replaceChildren();
  expensesCount.textContent = `${expenses.length} egresos recientes`;

  if (expenses.length === 0) {
    const row = document.createElement("tr");
    const cell = createTextCell("Aún no hay egresos registrados.", "empty-row");
    cell.colSpan = 5;
    row.append(cell);
    expensesBody.append(row);
    return;
  }

  for (const expense of expenses) {
    const row = document.createElement("tr");
    row.append(
      createTextCell(expense.concept),
      createTextCell(expense.category),
      createTextCell(formatDate(expense.date)),
      createTextCell(expense.reference || "—"),
      createTextCell(formatCurrency(expense.amount), "charge-balance")
    );
    expensesBody.append(row);
  }
}

async function loadExpenses() {
  refreshButton.disabled = true;
  expensesListMessage.textContent = "";

  try {
    const response = await fetch("/api/expenses", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudieron cargar los egresos.");
    }

    renderExpenses(result.expenses);
  } catch (error) {
    console.error("Could not load expenses:", error);
    expensesCount.textContent = "Error al cargar";
    setMessage(expensesListMessage, error.message || "No se pudieron cargar los egresos.");
  } finally {
    refreshButton.disabled = false;
  }
}

expenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(expenseMessage, "");
  expenseSubmit.disabled = true;
  expenseSubmit.textContent = "Registrando...";

  try {
    const response = await fetch("/api/expenses", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        concept: expenseForm.elements.concept.value,
        category: expenseForm.elements.category.value,
        date: expenseDate.value,
        amount: expenseForm.elements.amount.value,
        reference: expenseForm.elements.reference.value
      })
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudo registrar el egreso.");
    }

    setMessage(
      expenseMessage,
      `Egreso registrado por ${formatCurrency(result.expense.amount)}.`,
      true
    );
    expenseForm.reset();
    expenseDate.value = localDateValue(new Date());
    await loadExpenses();
  } catch (error) {
    console.error("Could not register expense:", error);
    setMessage(expenseMessage, error.message || "No se pudo registrar el egreso.");
  } finally {
    expenseSubmit.disabled = false;
    expenseSubmit.textContent = "Registrar egreso";
  }
});

refreshButton.addEventListener("click", loadExpenses);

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

function localDateValue(date) {
  const adjustedDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjustedDate.toISOString().slice(0, 10);
}

expenseDate.max = localDateValue(new Date());
expenseDate.value = expenseDate.max;
loadExpenses();
