export function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Correo o contraseña incorrectos. Verifica e intenta de nuevo.';
  if (lower.includes('email not confirmed')) return 'Debes confirmar tu correo antes de ingresar. Revisa tu bandeja de entrada.';
  if (lower.includes('too many requests')) return 'Demasiados intentos. Espera unos minutos y vuelve a intentar.';
  if (lower.includes('user not found')) return 'No existe una cuenta autorizada con ese correo.';
  if (lower.includes('password should be at least')) return 'La contraseña debe tener al menos 8 caracteres.';
  if (lower.includes('auth session missing')) return 'El enlace expiró. Solicita uno nuevo desde “Olvidé mi contraseña”.';
  if (lower.includes('rate limit')) return 'Se alcanzó el límite de envíos. Espera unos minutos antes de reintentar.';
  return message;
}
