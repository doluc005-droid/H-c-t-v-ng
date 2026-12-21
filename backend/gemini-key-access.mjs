/** @param {(name: string) => string | undefined | null} getEnv
 * @returns {{kind: 'configured', keys: string[]} | {kind: 'missing' | 'misconfigured'}}
 */
export function resolveGeminiKeysForUser(getEnv, userId) {
  const slots = [];
  for (let index = 1; index <= 3; index++) {
    const slotUserId = String(getEnv(`LEXI_GEMINI_UID_${index}`) || '').trim();
    const key = String(getEnv(`LEXI_GEMINI_KEY_${index}`) || '').trim();
    const backup = String(getEnv(`LEXI_GEMINI_KEY_${index}_BACKUP`) || '').trim();
    if (slotUserId || key || backup) slots.push({userId: slotUserId, key, backup});
  }
  const legacyUserId = String(getEnv('ALLOWED_USER_ID') || '').trim();
  const legacyKey = String(getEnv('GEMINI_API_KEY') || '').trim();
  const matches = slots.filter(slot => slot.userId === userId);
  if (matches.length > 1) return {kind: 'misconfigured'};
  const match = matches[0];
  const primary = match?.key || (legacyUserId === userId ? legacyKey : '');
  if (!primary) return match ? {kind: 'misconfigured'} : {kind: 'missing'};
  const keys = [primary];
  if (match?.backup && match.backup !== primary) keys.push(match.backup);
  const assigned = [];
  for (const slot of slots) {
    if (slot.userId && slot.key) assigned.push({userId: slot.userId, key: slot.key});
    if (slot.userId && slot.backup) assigned.push({userId: slot.userId, key: slot.backup});
  }
  if (legacyUserId && legacyKey) assigned.push({userId: legacyUserId, key: legacyKey});
  if (keys.some(key => assigned.some(item => item.key === key && item.userId !== userId))) {
    return {kind: 'misconfigured'};
  }
  return {kind: 'configured', keys};
}
