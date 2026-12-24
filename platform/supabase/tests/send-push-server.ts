// LOCAL TESTS ONLY. The real send-push function, with one difference: what it sends to Google's push service
// goes to the test's made-up phone (PHONE) instead. Run by live.sh.
const real = globalThis.fetch;
globalThis.fetch = ((to: string | URL | Request, how?: RequestInit) =>
  real(String(to instanceof Request ? to.url : to).startsWith('https://fcm.googleapis.com/') ? Deno.env.get('PHONE')! : to, how)) as typeof fetch;
await import('../functions/send-push/index.ts');
