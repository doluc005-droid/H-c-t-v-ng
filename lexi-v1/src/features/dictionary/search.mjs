import {normalizeWord} from '../../domain/cards.mjs';

export function searchCards(cards, query = '', lang = 'all') {
  const normalizedQuery = normalizeWord(query);
  return cards.filter(card =>
    (lang === 'all' || card.lang === lang) &&
    (!normalizedQuery || normalizeWord(`${card.word} ${card.meaning}`).includes(normalizedQuery))
  );
}
