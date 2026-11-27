// Small helpers for game join codes (e.g. "K7MX4Q").

export const CODE_LENGTH = 6;

// Uppercase, remove spaces and other characters, max 6 characters.
export function cleanCode(text) {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}

// The link you can send to friends: opening it joins the game.
export function joinLink(code) {
  return window.location.origin + '/join/' + code;
}

// Turn errors from the database functions into Swedish messages.
export function gameErrorMessage(error) {
  const message = error && error.message ? error.message : '';

  if (message.includes('invalid_code')) {
    return 'Det finns inget spel med den koden. Kolla att den är rätt.';
  }
  if (message.includes('removed_from_game')) {
    return 'Du har tagits bort från det här spelet.';
  }
  if (message.includes('name_required')) {
    return 'Skriv ett namn på spelet.';
  }
  if (message.includes('name_too_long')) {
    return 'Namnet får vara max 80 tecken.';
  }
  if (message.includes('cannot_remove_owner')) {
    return 'Den som skapade spelet kan inte tas bort.';
  }
  if (message.includes('not_allowed')) {
    return 'Bara den som skapade spelet får göra det.';
  }
  return 'Något gick fel: ' + message;
}

// Copy text to the clipboard. Returns true if it worked.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    return false;
  }
}
