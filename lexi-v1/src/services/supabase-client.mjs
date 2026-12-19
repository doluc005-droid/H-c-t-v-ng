export function createLexiSupabaseClient(createClient, url, publicKey) {
  return createClient(url, publicKey, {db: {retry: false}});
}
