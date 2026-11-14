Refactor `src/form.mjs`: the email-address check is duplicated inline in two
functions. Extract it into a single exported helper `isValidEmail(email)` and
use it in both `validateUser` and `validateSignup`.

Keep all existing behavior and tests passing.
