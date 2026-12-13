// Deck helpers for Blind Card
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['S', 'H', 'D', 'C']; // spades, hearts, diamonds, clubs
export const JOKER = 'JOKER';

export function buildDeck(decks, withJokers) {
  const cards = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) cards.push({ id: `${d}-${rank}${suit}`, rank, suit });
    }
    if (withJokers) {
      cards.push({ id: `${d}-JOKER1`, rank: JOKER, suit: null });
      cards.push({ id: `${d}-JOKER2`, rank: JOKER, suit: null });
    }
  }
  return cards;
}

// Fisher–Yates shuffle (in place). `rand` is injectable for tests.
export function shuffle(cards, rand = Math.random) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export function rankIndex(rank) {
  return rank === JOKER ? 99 : RANKS.indexOf(rank);
}

export function sortHand(hand) {
  return hand.sort((a, b) => rankIndex(a.rank) - rankIndex(b.rank) || String(a.suit).localeCompare(String(b.suit)));
}
