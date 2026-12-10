export function serializeBackup(cards) {
  return JSON.stringify(cards, null, 2);
}

export function parseBackup(text, existingCards, createId = () => crypto.randomUUID()) {
  let cards;
  try {
    cards = JSON.parse(text);
  } catch {
    throw new Error('Bản sao không hợp lệ');
  }
  if (!Array.isArray(cards) || cards.length > 10000 || cards.some(card =>
    !card || typeof card.word !== 'string' || !card.word.trim() ||
    typeof card.ipa !== 'string' || typeof card.example !== 'string' ||
    !Array.isArray(card.history) || !['en', 'zh'].includes(card.lang)
  )) throw new Error('Bản sao không hợp lệ');

  const seen = new Set(existingCards.map(card => `${card.lang}:${card.word.trim().normalize('NFC').toLowerCase()}`));
  const restored = [];
  for (const card of cards) {
    const key = `${card.lang}:${card.word.trim().normalize('NFC').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    restored.push({...card, id: createId()});
  }
  return restored;
}
