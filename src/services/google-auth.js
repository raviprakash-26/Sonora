// Optional Google sign-in (read-only) using Google Identity Services.
// The access token lives in memory only and is gone when the tab closes.
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
let token = null;
let expiresAt = 0;
let scriptPromise = null;

export const getToken = () => (token && Date.now() < expiresAt ? token : null);

export function loadGoogleScript() {
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error('Could not load Google sign-in. Check your connection or content blocker.'));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

export async function signIn(clientId) {
  await loadGoogleScript();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (response) => {
        if (response.error) return reject(new Error(response.error_description ?? response.error));
        token = response.access_token;
        expiresAt = Date.now() + (Number(response.expires_in) - 60) * 1000;
        resolve();
      },
      error_callback: (error) => reject(new Error(error.type === 'popup_closed'
        ? 'Sign-in window was closed before finishing.'
        : 'Google sign-in did not open. Allow pop-ups for this site and try again.')),
    });
    client.requestAccessToken();
  });
}

export function signOut() {
  if (token) globalThis.google?.accounts.oauth2.revoke(token, () => {});
  token = null;
  expiresAt = 0;
}
