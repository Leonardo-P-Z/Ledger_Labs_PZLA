const paymentForm = document.querySelector("#payment-form");
const memberSelect = document.querySelector("#payment-member");
const methodSelect = document.querySelector("#payment-method");
const referenceInput = document.querySelector("#payment-reference");
const chargeList = document.querySelector("#open-charges-list");
const chargeCaption = document.querySelector("#open-charges-caption");
const chargeMessage = document.querySelector("#open-charges-message");
const allocationMessage = document.querySelector("#allocation-message");
const paymentMessage = document.querySelector("#payment-message");
const paymentTotal = document.querySelector("#payment-total");
const submitButton = document.querySelector("#submit-payment");
const paymentsBody = document.querySelector("#payments-table-body");
const paymentsCount = document.querySelector("#payments-count");
const recentMessage = document.querySelector("#recent-payments-message");
const refreshButton = document.querySelector("#refresh-payments");
const logoutButton = document.querySelector("#logout-button");

const moneyPattern = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/;
const currencyFormatter = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN"
});
const dateFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "short",
  year: "numeric"
});
let openChargesRequest = 0;

function parseCents(value) {
  if (!moneyPattern.test(value)) {
    return null;
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function formatCurrency(value) {
  return currencyFormatter.format(Number(value));
}

function formatCents(value) {
  return currencyFormatter.format(Number(value) / 100);
}

function formatDate(value) {
  const dateValue = value.includes("T") ? value : `${value}T00:00:00`;
  return dateFormatter.format(new Date(dateValue));
}

function createTextCell(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) {
    cell.className = className;
  }
  return cell;
}

function showMessage(element, text, success = false) {
  element.textContent = text;
  element.classList.toggle("is-success", success);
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

function getSelectedAllocations() {
  const allocations = [];
  let total = 0n;

  for (const row of chargeList.querySelectorAll(".open-charge")) {
    const checkbox = row.querySelector(".charge-checkbox");
    if (!checkbox.checked) {
      continue;
    }

    const amountInput = row.querySelector(".charge-amount-input");
    const amountCents = parseCents(amountInput.value);
    if (amountCents === null || amountCents <= 0n) {
      return {
        allocations: [],
        total: null,
        error: "Ingresa un abono válido, mayor a cero y con hasta dos decimales."
      };
    }

    const balanceCents = parseCents(amountInput.max);
    if (balanceCents === null || amountCents > balanceCents) {
      return {
        allocations: [],
        total: null,
        error: "El abono no puede superar el saldo pendiente del cargo."
      };
    }

    total += amountCents;
    allocations.push({
      chargeId: Number(row.dataset.chargeId),
      amount: amountInput.value
    });
  }

  return { allocations, total };
}

function updatePaymentTotal() {
  const selected = getSelectedAllocations();
  const totalIsWithinLimit = selected.total !== null && selected.total <= 9999999999n;
  const valid = selected.total !== null
    && selected.total > 0n
    && totalIsWithinLimit;

  paymentTotal.textContent = selected.total === null
    ? "—"
    : formatCents(selected.total);
  submitButton.disabled = !valid || !memberSelect.value;
  showMessage(
    allocationMessage,
    selected.error || (selected.total !== null && !totalIsWithinLimit
      ? "El total del recibo excede el máximo permitido."
      : "")
  );
}

function renderOpenCharges(charges, hasMember = true) {
  chargeList.replaceChildren();

  if (charges.length === 0) {
    const empty = document.createElement("p");
    empty.className = "charges-empty";
    empty.textContent = hasMember
      ? "Este socio no tiene cargos con saldo pendiente."
      : "Selecciona un socio para ver sus cargos pendientes.";
    chargeList.append(empty);
    chargeCaption.textContent = hasMember
      ? "No hay saldo pendiente por cobrar."
      : "Selecciona un socio para consultar sus cargos.";
    updatePaymentTotal();
    return;
  }

  chargeCaption.textContent = `${charges.length} cargos disponibles. Selecciona uno o más e indica cuánto abonar.`;

  for (const charge of charges) {
    const row = document.createElement("div");
    const checkbox = document.createElement("input");
    const info = document.createElement("span");
    const concept = document.createElement("strong");
    const balance = document.createElement("small");
    const amount = document.createElement("label");
    const amountInput = document.createElement("input");
    const currencyCode = document.createElement("small");

    row.className = "open-charge";
    row.dataset.chargeId = String(charge.id);

    checkbox.className = "charge-checkbox";
    checkbox.type = "checkbox";
    checkbox.id = `charge-${charge.id}`;
    checkbox.setAttribute("aria-label", `Aplicar pago a ${charge.concept}`);

    info.className = "open-charge-info";
    concept.textContent = charge.concept;
    balance.textContent = `Saldo pendiente: ${formatCurrency(charge.balance)}`;
    info.append(concept, balance);

    amount.className = "open-charge-amount";
    amount.htmlFor = `amount-${charge.id}`;
    amount.append(document.createTextNode("$"));

    amountInput.className = "charge-amount-input";
    amountInput.id = `amount-${charge.id}`;
    amountInput.type = "number";
    amountInput.min = "0.01";
    amountInput.max = charge.balance;
    amountInput.step = "0.01";
    amountInput.value = charge.balance;
    amountInput.disabled = true;
    amountInput.setAttribute("aria-label", `Monto a abonar a ${charge.concept}`);

    currencyCode.textContent = "MXN";
    amount.append(amountInput, currencyCode);

    checkbox.addEventListener("change", () => {
      amountInput.disabled = !checkbox.checked;
      updatePaymentTotal();
    });
    amountInput.addEventListener("input", updatePaymentTotal);

    row.append(checkbox, info, amount);
    chargeList.append(row);
  }

  updatePaymentTotal();
}

async function loadMembers() {
  const response = await fetch("/api/members", {
    credentials: "same-origin",
    headers: { Accept: "application/json" }
  });

  if (redirectForAuth(response)) {
    return;
  }

  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "No se pudo cargar el padrón de socios.");
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Selecciona un socio";
  memberSelect.replaceChildren(placeholder);

  for (const member of result.members) {
    const option = document.createElement("option");
    option.value = String(member.id);
    option.textContent = `${member.number} · ${member.name}${member.active ? "" : " (inactivo)"}`;
    memberSelect.append(option);
  }
}

async function loadOpenCharges(memberId) {
  const requestId = ++openChargesRequest;
  chargeList.replaceChildren();
  chargeCaption.textContent = "Cargando cargos pendientes...";
  chargeMessage.textContent = "";
  paymentTotal.textContent = "$0.00";
  submitButton.disabled = true;

  if (!memberId) {
    renderOpenCharges([], false);
    return;
  }

  try {
    const response = await fetch(`/api/payments/open-charges?memberId=${encodeURIComponent(memberId)}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudieron cargar los cargos pendientes.");
    }

    if (requestId !== openChargesRequest) {
      return;
    }
    renderOpenCharges(result.charges);
  } catch (error) {
    if (requestId !== openChargesRequest) {
      return;
    }
    console.error("Could not load open charges:", error);
    chargeCaption.textContent = "No se pudieron cargar los cargos.";
    showMessage(chargeMessage, error.message || "No se pudieron cargar los cargos pendientes.");
  }
}

async function loadPayments() {
  refreshButton.disabled = true;
  recentMessage.textContent = "";

  try {
    const response = await fetch("/api/payments", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudieron cargar los recibos.");
    }

    paymentsBody.replaceChildren();
    paymentsCount.textContent = `${result.payments.length} recibos recientes`;

    if (result.payments.length === 0) {
      const row = document.createElement("tr");
      const cell = createTextCell("Aún no hay pagos registrados.", "empty-row");
      cell.colSpan = 6;
      row.append(cell);
      paymentsBody.append(row);
      return;
    }

    for (const payment of result.payments) {
      const row = document.createElement("tr");
      const memberCell = document.createElement("td");
      const member = document.createElement("span");
      const name = document.createElement("strong");
      const number = document.createElement("small");

      member.className = "payment-member";
      name.textContent = payment.member.name;
      number.textContent = payment.member.number || "Sin número de socio";
      member.append(name, number);
      memberCell.append(member);

      row.append(
        createTextCell(`REC-${payment.id}`, "receipt-number"),
        memberCell,
        createTextCell(formatDate(payment.date)),
        createTextCell(payment.method),
        createTextCell(payment.reference || "—"),
        createTextCell(formatCurrency(payment.amount), "receipt-amount")
      );
      paymentsBody.append(row);
    }
  } catch (error) {
    console.error("Could not load recent payments:", error);
    paymentsCount.textContent = "Error al cargar";
    showMessage(recentMessage, error.message || "No se pudieron cargar los recibos.");
  } finally {
    refreshButton.disabled = false;
  }
}

memberSelect.addEventListener("change", () => {
  showMessage(paymentMessage, "");
  loadOpenCharges(memberSelect.value);
});

paymentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage(paymentMessage, "");
  const selected = getSelectedAllocations();

  if (!memberSelect.value || selected.allocations.length === 0 || selected.total === null) {
    showMessage(paymentMessage, selected.error || "Selecciona al menos un cargo e ingresa un abono válido.");
    return;
  }

  if (selected.total > 9999999999n) {
    showMessage(paymentMessage, "El total del recibo excede el máximo permitido.");
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "Registrando...";

  try {
    const response = await fetch("/api/payments", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId: Number(memberSelect.value),
        method: methodSelect.value,
        reference: referenceInput.value,
        allocations: selected.allocations
      })
    });

    if (redirectForAuth(response)) {
      return;
    }

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "No se pudo registrar el pago.");
    }

    showMessage(
      paymentMessage,
      `Recibo REC-${result.payment.id} registrado por ${formatCurrency(result.payment.amount)}.`,
      true
    );
    referenceInput.value = "";
    await loadOpenCharges(memberSelect.value);
    await loadPayments();
  } catch (error) {
    console.error("Could not register payment:", error);
    showMessage(paymentMessage, error.message || "No se pudo registrar el pago.");
  } finally {
    submitButton.textContent = "Registrar pago";
    updatePaymentTotal();
  }
});

memberSelect.addEventListener("change", updatePaymentTotal);
refreshButton.addEventListener("click", loadPayments);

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

loadMembers().catch((error) => {
  console.error("Could not initialize payment page:", error);
  memberSelect.disabled = true;
  showMessage(chargeMessage, error.message || "No se pudo cargar el padrón de socios.");
});
loadPayments();
