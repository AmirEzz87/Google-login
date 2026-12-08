// Public deployment settings only. This frontend has NO deployed authorization backend.
// Configure a new, independently reviewed backend before enabling account linking.
export default Object.freeze({
  authorizationEndpoint: '',
  expectedClientId: 'luxidom-google-home',
  allowedRedirectUris: Object.freeze([
    'https://oauth-redirect.googleusercontent.com/r/luxidom-003e27'
  ]),
  requestTimeoutMs: 12000
});
