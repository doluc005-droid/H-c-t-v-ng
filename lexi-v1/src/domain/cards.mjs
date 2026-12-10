export function normalizeWord(value) {
  return String(value ?? '').trim().normalize('NFC').toLowerCase();
}

export function createCard(card, createId = () => crypto.randomUUID()) {
  return {
    id: createId(),
    word: card.word.trim(),
    lang: card.lang || 'en',
    ipa: card.ipa,
    pos: card.pos,
    meaning: card.meaning,
    definition: card.definition,
    example: card.example,
    translation: card.translation,
    level: card.level,
    last_review: null,
    due_at: null,
    interval_days: 0,
    stability: 0,
    successes: 0,
    lapses: 0,
    history: []
  };
}
