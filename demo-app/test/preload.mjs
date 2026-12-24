/** tests only: the server under test reaches the local fake issuer instead of twoyoo.com */
const real = globalThis.fetch;
globalThis.fetch = (url, init) => real(String(url).replace("https://twoyoo.com", process.env.FAKE_ISSUER), init);
