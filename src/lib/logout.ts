// Logout is POST-only and ends every session this browser holds
export function logout() {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = "/api/auth/logout";
  document.body.appendChild(form);
  form.submit();
}
