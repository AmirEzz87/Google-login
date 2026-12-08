// Public deployment settings only; the isolated authorization backend is deployed.
// OAuth secrets and privileged API keys remain on Supabase, never in this file.
export default Object.freeze({
  authorizationEndpoint: 'https://kfywvpgsjdixkaspqdmf.supabase.co/functions/v1/luxidom-google-authorize',
  expectedClientId: 'luxidom-google-home',
  allowedRedirectUris: Object.freeze([
    'https://oauth-redirect.googleusercontent.com/r/luxidom-003e27'
  ]),
  requestTimeoutMs: 12000
});
