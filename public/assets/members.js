const form = document.querySelector("#member-form");
const formMessage = document.querySelector("#form-message");
const submitButton = document.querySelector("#submit-member");
const cancelEditButton = document.querySelector("#cancel-edit");
const numberInput = document.querySelector("#number");
const passwordInput = document.querySelector("#password");
const passwordConfirmation = document.querySelector("#password-confirmation");
const formHeading = document.querySelector("#member-form-heading");
const formDescription = document.querySelector("#member-form-description");
const passwordLabel = document.querySelector("#password-label");
const passwordConfirmationLabel = document.querySelector("#password-confirmation-label");
const passwordHint = document.querySelector("#password-hint");
const tableBody = document.querySelector("#members-table-body");
const memberCount = document.querySelector("#member-count");
const listMessage = document.querySelector("#list-message");
const refreshButton = document.querySelector("#refresh-members");
const logoutButton = document.querySelector("#logout-button");
let nextNumberLoaded = false;
let nextNumberRequest = 0;
let editingMemberId = null;
let members = [];
submitButton.disabled = true;

function initials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function createTextCell(value) {
  const cell = document.createElement("td");
  cell.textContent = value;
  return cell;
}

function showFormMessage(text, success = false) {
  formMessage.textContent = text;
  formMessage.classList.toggle("is-success", success);
}

function renderMembers(members) {
  tableBody.replaceChildren();
  memberCount.textContent = `${members.length} ${members.length === 1 ? "socio registrado" : "socios registrados"}`;

  if (members.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "empty-row";
    cell.colSpan = 4;
    cell.textContent = "Aún no hay socios registrados.";
    row.append(cell);
    tableBody.append(row);
    return;
  }

  for (const member of members) {
    const row = document.createElement("tr");
    const identityCell = document.createElement("td");
    const selectButton = document.createElement("button");
    const identity = document.createElement("div");
    const avatar = document.createElement("span");
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    const email = document.createElement("small");
    const hint = document.createElement("small");

    identity.className = "member-cell";
    avatar.className = "member-initials";
    avatar.textContent = initials(member.name);
    copy.className = "member-cell-copy";
    name.textContent = member.name;
    email.textContent = member.email;
    hint.className = "member-select-hint";
    hint.textContent = "Seleccionar para editar";
    copy.append(name, email, hint);
    identity.append(avatar, copy);
    selectButton.type = "button";
    selectButton.className = "member-select-button";
    selectButton.setAttribute("aria-label", `Editar socio ${member.number}, ${member.name}`);
    selectButton.append(identity);
    selectButton.addEventListener("click", () => selectMember(member.id));
    identityCell.append(selectButton);

    const stateCell = document.createElement("td");
    const state = document.createElement("span");
    state.className = "member-state";
    state.textContent = member.active ? "Activo" : "Inactivo";
    stateCell.append(state);

    if (member.id === editingMemberId) {
      row.classList.add("is-selected");
    }
    row.addEventListener("click", (event) => {
      if (!event.target.closest("button")) {
        selectMember(member.id);
      }
    });

    row.append(
      identityCell,
      createTextCell(member.number),
      createTextCell(`$${Number(member.monthlyFee).toFixed(2)} MXN`),
      stateCell
    );
    tableBody.append(row);
  }
}

async function loadMembers() {
  refreshButton.disabled = true;
  listMessage.textContent = "";

  try {
    const response = await fetch("/api/members", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const result = await response.json();

    if (response.status === 401) {
      window.location.replace("/login");
      return;
    }

    if (response.status === 403) {
      window.location.replace("/member");
      return;
    }

    if (!response.ok) {
      throw new Error(result.error || "No se pudo cargar la lista de socios.");
    }

    members = result.members;
    renderMembers(result.members);
  } catch (error) {
    console.error("Could not load members:", error);
    listMessage.textContent = error.message || "No se pudo cargar la lista de socios.";
    memberCount.textContent = "Error al cargar";
  } finally {
    refreshButton.disabled = false;
  }
}

async function loadNextNumber() {
  if (editingMemberId !== null) {
    return;
  }

  const requestId = ++nextNumberRequest;
  nextNumberLoaded = false;
  submitButton.disabled = true;
  numberInput.value = "";

  try {
    const response = await fetch("/api/members/next-number", {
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
      throw new Error(result.error || "No se pudo obtener el siguiente número de socio.");
    }

    if (requestId !== nextNumberRequest || editingMemberId !== null) {
      return;
    }

    numberInput.value = result.number;
    nextNumberLoaded = true;
  } catch (error) {
    if (requestId !== nextNumberRequest || editingMemberId !== null) {
      return;
    }

    console.error("Could not load the next member number:", error);
    showFormMessage(error.message || "No se pudo obtener el siguiente número de socio.");
  } finally {
    if (requestId === nextNumberRequest && editingMemberId === null) {
      submitButton.disabled = !nextNumberLoaded;
    }
  }
}

function setFormMode(member = null) {
  nextNumberRequest += 1;
  editingMemberId = member ? member.id : null;
  form.reset();
  passwordInput.value = "";
  passwordConfirmation.value = "";

  if (member) {
    numberInput.value = member.number;
    form.elements.name.value = member.name;
    form.elements.email.value = member.email;
    form.elements.monthlyFee.value = member.monthlyFee;
    formHeading.textContent = "Editar socio";
    formDescription.textContent = `Actualiza los datos de ${member.number}.`;
    passwordLabel.textContent = "Nueva contraseña";
    passwordConfirmationLabel.textContent = "Confirmar nueva contraseña";
    passwordInput.required = false;
    passwordConfirmation.required = false;
    passwordHint.textContent = "Déjalas vacías para conservar la contraseña actual. Si la cambias, usa al menos 12 caracteres.";
    cancelEditButton.hidden = false;
    submitButton.textContent = "Guardar cambios";
  } else {
    form.elements.monthlyFee.value = "500.00";
    formHeading.textContent = "Agregar socio";
    formDescription.textContent = "La contraseña se guardará como un hash seguro.";
    passwordLabel.textContent = "Contraseña inicial";
    passwordConfirmationLabel.textContent = "Confirmar contraseña";
    passwordInput.required = true;
    passwordConfirmation.required = true;
    passwordHint.textContent = "Usa al menos 12 caracteres y comparte la contraseña de forma segura con el socio.";
    cancelEditButton.hidden = true;
    submitButton.textContent = "Crear cuenta de socio";
    nextNumberLoaded = false;
    loadNextNumber();
    return;
  }

  nextNumberLoaded = true;
  submitButton.disabled = false;
}

function selectMember(memberId) {
  const member = members.find((item) => item.id === memberId);
  if (!member) {
    showFormMessage("No se encontró el socio seleccionado. Actualiza la lista.");
    return;
  }

  setFormMode(member);
  showFormMessage("");
  renderMembers(members);
  formHeading.scrollIntoView({ behavior: "smooth", block: "center" });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showFormMessage("");

  if (!nextNumberLoaded) {
    showFormMessage("Espera a que se cargue el siguiente número de socio.");
    return;
  }

  if (editingMemberId === null || passwordInput.value || passwordConfirmation.value) {
    if (passwordInput.value !== passwordConfirmation.value) {
      showFormMessage("Las contraseñas no coinciden.");
      passwordConfirmation.focus();
      return;
    }

    if (passwordInput.value.length > 0 && passwordInput.value.length < 12) {
      showFormMessage("La nueva contraseña debe tener al menos 12 caracteres.");
      passwordInput.focus();
      return;
    }
  }

  submitButton.disabled = true;
  const wasEditing = editingMemberId !== null;
  const memberId = editingMemberId;
  submitButton.textContent = wasEditing ? "Guardando cambios..." : "Creando cuenta...";

  try {
    const response = await fetch(
      wasEditing ? `/api/members/${encodeURIComponent(memberId)}` : "/api/members",
      {
        method: wasEditing ? "PUT" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          number: numberInput.value,
          name: form.elements.name.value,
          email: form.elements.email.value,
          monthlyFee: form.elements.monthlyFee.value,
          ...(passwordInput.value ? { password: passwordInput.value } : {})
        })
      }
    );
    const result = await response.json();

    if (!response.ok) {
      showFormMessage(result.error || (wasEditing ? "No se pudo actualizar el socio." : "No se pudo crear el socio."));
      return;
    }

    setFormMode();
    showFormMessage(
      wasEditing
        ? `Se actualizaron los datos de ${result.member.name} (${result.member.number}).`
        : `Se creó la cuenta de ${result.member.name} con el número ${result.member.number}.`,
      true
    );
    await loadMembers();
  } catch (error) {
    console.error("Could not save member:", error);
    showFormMessage("No se pudo guardar el socio. Inténtalo de nuevo.");
  } finally {
    if (editingMemberId !== null) {
      submitButton.disabled = false;
      submitButton.textContent = "Guardar cambios";
    } else {
      submitButton.disabled = !nextNumberLoaded;
      submitButton.textContent = "Crear cuenta de socio";
    }
  }
});

cancelEditButton.addEventListener("click", () => {
  setFormMode();
  showFormMessage("");
});

refreshButton.addEventListener("click", loadMembers);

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

loadMembers();
loadNextNumber();
