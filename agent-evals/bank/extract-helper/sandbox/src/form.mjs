export function validateUser(u) {
  if (!u.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) return { ok: false, error: 'email' };
  if (!u.name || u.name.length < 2) return { ok: false, error: 'name' };
  return { ok: true };
}

export function validateSignup(u) {
  if (!u.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) return { ok: false, error: 'email' };
  if (!u.password || u.password.length < 8) return { ok: false, error: 'password' };
  return { ok: true };
}
