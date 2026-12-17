const form = document.querySelector("#login-form");
const emailInput = document.querySelector("#email");
const passwordInput = document.querySelector("#password");
const passwordToggle = document.querySelector("#password-toggle");
const message = document.querySelector("#form-message");
const submitButton = document.querySelector("#submit-button");

passwordToggle.addEventListener("click", () => {
  const isPassword = passwordInput.type === "password";
  passwordInput.type = isPassword ? "text" : "password";
  passwordToggle.textContent = isPassword ? "Ocultar" : "Mostrar";
  passwordToggle.setAttribute("aria-label", isPassword ? "Ocultar contraseña" : "Mostrar contraseña");
  passwordToggle.setAttribute("aria-pressed", String(isPassword));
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "";
  submitButton.disabled = true;
  submitButton.firstElementChild.textContent = "Verificando...";

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        email: emailInput.value,
        password: passwordInput.value
      })
    });
    const result = await response.json();

    if (!response.ok) {
      message.textContent = result.error || "No fue posible iniciar sesión.";
      passwordInput.select();
      return;
    }

    window.location.replace("/");
  } catch (error) {
    console.error("Login request failed:", error);
    message.textContent = "No se pudo conectar con el servidor. Inténtalo de nuevo.";
  } finally {
    submitButton.disabled = false;
    submitButton.firstElementChild.textContent = "Iniciar sesión";
  }
});
